// Rekenkern: netwerk, liftstatus, afdalingen, terugweg, hutten. Geen scherm, geen netwerkverzoeken.
// Tijden zijn minuten na middernacht (Oostenrijkse tijd). Getest met: node test/core.test.mjs

import { samen } from './sneeuw.js';

export const hm = m => { m = Math.round(m); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const rad = Math.PI / 180;
export const dist = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(47.32 * rad));

// Vaste aannames. Ze staan ook in het scherm "Uitleg".
export const RULES = {
  open: 8 * 60 + 30, close: 16 * 60, pisteClose: 17 * 60,   // bedrijfstijden volgens snow-space.com, zie ook tijden()
  ski: 4.5, skiSlow: 3.2,                                   // m/s, gemiddeld inclusief korte stops
  wait: 2, waitSafe: 6,                                     // min per lift: routes en veilige terugweg
  warn: 30,                                                 // pas over de terugweg beginnen onder deze speling (min)
  dal: 1100, dorp: 500,                                     // onder 1.100 m is het dal, en een lift binnen 500 m van een dorp hoort erbij: gekozen
};

// Wanneer sluiten de liften, en tot hoe laat mag je in het dal aankomen? Vanaf 1 februari draaien de liften een kwartier langer, bij Snow Space en bij de Shuttleberg.
// De pistes van de Shuttleberg sluiten om 16:30, een half uur eerder dan de rest. Bron: www.snow-space.com/openlifts en www.shuttleberg.com, gelezen 26-12-2026
export const tijden = (day = '', dorp = '') => ({ close: RULES.close + (day.slice(5) >= '02-01' && day.slice(5) < '07' ? 15 : 0), eind: ['Flachauwinkl', 'Kleinarl'].includes(dorp) ? RULES.pisteClose - 30 : RULES.pisteClose });

// ---------- netwerk ----------
export function makeNet(raw) {
  const out = raw.nodes.map(() => []), inn = raw.nodes.map(() => []);
  const add = (a, b, e) => { const x = { ...e, a, b }; out[a].push(x); inn[b].push(x); };
  raw.trails.forEach((t, i) => add(t.a, t.b, { t: 'p', i }));
  raw.lifts.forEach((l, i) => {
    const n = l.s.length;
    for (let j = 0; j + 1 < n; j++) {
      add(l.s[j], l.s[j + 1], { t: 'l', i, f: 1 / (n - 1) });
      if (l.both || l.af) add(l.s[j + 1], l.s[j], { t: 'l', i, f: 1 / (n - 1), back: true, af: !l.both });     // af: alleen als noodweg naar huis, zie usable
    }
  });
  raw.walks.forEach((w, i) => { add(w.a, w.b, { t: 'w', i, af: !!w.af }); if (!w.af) add(w.b, w.a, { t: 'w', i }); });
  return { ...raw, out, inn };
}

// Waar begint een piste? Bij de stukken waar je van boven niet al op hetzelfde nummer zat. Loopt een nummer even over een andere piste, dan is het vervolg geen begin (tot 1 km terug, gekozen).
export function begin(net) {
  return net.trails.map((t, i) => i).filter(i => {
    const t = net.trails[i]; if (!t.no) return false; const ver = new Map([[t.a, 0]]), rij = [t.a];
    while (rij.length) { const n = rij.shift(), d = ver.get(n); for (const e of net.inn[n]) { if (e.t === 'l') continue; const u = e.t === 'p' && net.trails[e.i]; if (u && u !== t && u.no === t.no && u.d === t.d) return false; const k = d + (u || net.walks[e.i]).len; if (k < 1000 && k < (ver.get(e.a) ?? 1e9)) { ver.set(e.a, k); rij.push(e.a); } } }
    return true;
  });
}

// ---------- status van liften en pistes ----------
const norm = s => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/^\d+[a-z]?\s+/, '').replace(/\biii\b/, '3').replace(/\bii\b/, '2').replace(/\bi\b\s*$/, '1')
  .normalize('NFD').replace(/[^a-z0-9]/g, '');
const known = s => s === 'open' ? 'open' : s === 'closed' || s === 'preparation' ? 'closed' : 'unknown';
// Waar een eigen melding over gaat: een piste met nummer, naam en kleur, of een los verbindingsstukje.
export const runKey = t => '#' + (t.no || t.nm ? [t.no, t.nm, t.d].join('|') : t.id);
// files: de nieuwste eerst. Staat iets niet in de nieuwste, dan telt de volgende.
export function readStatus(net, files, own = {}) {
  const L = new Map(), S = new Map(), N = new Map(), name = k => k.split('#')[0], keys = [...new Set(net.trails.flatMap(t => t.k))].map(name);
  for (const f of files.filter(Boolean).reverse()) {
    const naam = new Map();
    for (const l of f.lifts || []) { L.set(l.name, known(l.status)); L.set('~' + norm(l.name), known(l.status)); }
    for (const s of f.slopes || []) { S.set(s.name + '#' + s.difficulty, known(s.status)); const k = norm(s.name); naam.set(k, naam.has(k) ? null : known(s.status)); }
    for (const [k, v] of naam) N.set(k, v);
  }
  const lift = net.lifts.map(l => own[l.nm] || L.get(l.k) || L.get('~' + norm(l.k)) || [...L].find(([k]) => k[0] === '~' && norm(l.k).length > 8 && k.includes(norm(l.k)))?.[1] || 'unknown');
  // LiftRadar geeft een piste soms ineens een andere moeilijkheid. Dan zoeken we op naam, maar alleen als die naam bij één piste hoort.
  const read = k => k.startsWith('lift:') ? lift[net.lifts.findIndex(l => l.k === k.slice(5))] : S.get(k) ?? (keys.filter(x => x === name(k)).length === 1 ? N.get(norm(name(k))) : null);
  // Een eigen melding telt voor de piste zelf. Een stuk waar ook een andere piste over loopt blijft dan open.
  const solo = net.trails.filter(t => t.k.length === 1), named = new Set(solo.map(runKey)), mine = new Map(solo.filter(t => own[runKey(t)]).map(t => [t.k[0], own[runKey(t)]]));
  const trail = net.trails.map(t => {
    const o = own[runKey(t)]; if (o && (t.eens || !named.has(runKey(t)))) return o;
    const v = t.k.map(k => mine.get(k) ?? read(k)).filter(Boolean);
    if (!v.length || t.eens && (v.length < t.k.length || new Set(v).size > 1)) return 'unknown';
    return v.includes('open') ? 'open' : v.includes('unknown') ? 'unknown' : 'closed';
  });
  return { lift, trail };
}

// Begintijd van een lift. Een paar gondels starten later in het seizoen eerder op de dag (net.vroeg is de eerste dag).
export const opens = (net, i, day = '') => net.lifts[i].vroeg && day >= net.vroeg ? net.lifts[i].vroeg : net.lifts[i].op;

// ---------- tijd per stuk ----------
const pmin = (net, i, v) => net.trails[i].len / v / 60;
const usable = (net, e, c) => e.af && !c.af ? false : e.t === 'p' ? c.st.trail[e.i] !== 'closed' && c.allow[net.trails[e.i].d] !== false : e.t === 'l' ? c.st.lift[e.i] !== 'closed' && !(c.ban && c.ban.has(e.i)) : true;
const emin = (net, e, v, wait) => e.t === 'p' ? pmin(net, e.i, v) : e.t === 'l' ? net.lifts[e.i].min * e.f + wait : net.walks[e.i].len / 0.8 / 60;

function heapPush(h, x) { let i = h.push(x) - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= x[0]) break; h[i] = h[p]; i = p; } h[i] = x; }
function heapPop(h) { const r = h[0], x = h.pop(); if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[c][0] >= x[0]) break; h[i] = h[c]; i = c; } h[i] = x; } return r; }

// Kortste weg vanaf één of meer knopen. cost(e, minuten) bepaalt het gewicht, lifts:false = alleen skiën.
export function paths(net, from, c, { lifts = true, cost = null, v = RULES.ski, wait = RULES.wait } = {}) {
  const D = new Float64Array(net.nodes.length).fill(Infinity), T = new Float64Array(net.nodes.length).fill(Infinity), prev = [], h = [];
  for (const s of from) { D[s] = 0; T[s] = 0; heapPush(h, [0, s]); }
  while (h.length) {
    const [d, u] = heapPop(h); if (d > D[u]) continue;
    for (const e of net.out[u]) {
      if (e.t === 'l' && !lifts || !usable(net, e, c)) continue;
      const m = emin(net, e, v, wait), nd = d + (cost ? cost(e, m, T[u]) : m);
      if (nd < D[e.b] - 1e-9) { D[e.b] = nd; T[e.b] = T[u] + m; prev[e.b] = e; heapPush(h, [nd, e.b]); }
    }
  }
  const to = n => { if (D[n] === Infinity) return null; const p = []; const src = new Set(from); while (!src.has(n)) { p.push(prev[n]); n = prev[n].a; } return p.reverse(); };
  return { D, T, to };
}

// Voor de weg naar huis of naar de lunch: zwart alleen als het niet anders kan.
export const gentle = net => (e, m) => e.t === 'p' && net.trails[e.i].d === 'z' ? m * 4 + 5 : m;

// Laatste moment waarop je op elk punt nog weg kunt en vóór liftsluiting thuiskomt. -1 = lukt niet op ski's.
export function latest(net, base, c, { v = RULES.skiSlow, wait = RULES.waitSafe } = {}) {
  const L = new Float64Array(net.nodes.length).fill(-1), h = [];
  for (const b of base) { L[b] = c.eind ?? RULES.pisteClose; heapPush(h, [-L[b], b]); }
  while (h.length) {
    const [d, n] = heapPop(h); if (-d < L[n]) continue;
    for (const e of net.inn[n]) {
      if (!usable(net, e, c)) continue;
      const x = e.t === 'l' ? Math.min(c.close ?? RULES.close, L[n] - net.lifts[e.i].min * e.f) - wait : L[n] - emin(net, e, v, wait);
      if (x > L[e.a] + 1e-9) { L[e.a] = x; heapPush(h, [-x, e.a]); }
    }
  }
  return L;
}

// Hoe laat moet je op z'n laatst weg voor precies deze route? Zelfde regels als latest.
export const leaveBy = (net, path, { v = RULES.skiSlow, wait = RULES.waitSafe, close = RULES.close, eind = RULES.pisteClose } = {}) =>
  path.reduceRight((L, e) => e.t === 'l' ? Math.min(close, L - net.lifts[e.i].min * e.f) - wait : L - emin(net, e, v, wait), eind);

// ---------- knelpunten ----------
// Lift is een knelpunt als er zonder die lift geen skiverbinding tussen twee dorpen meer is.
export function bottlenecks(net, c) {
  const why = new Map(), B = Object.entries(net.base).filter(([k]) => ['Alpendorf', 'Wagrain', 'Flachau', 'Kleinarl'].includes(k));
  for (const [a, from] of B) {
    const P = paths(net, from, c);
    for (const [b, to] of B) {
      if (a === b) continue;
      const t = to.filter(n => P.D[n] < Infinity).sort((x, y) => P.D[x] - P.D[y])[0]; if (t == null) continue;
      for (const i of new Set(P.to(t).filter(e => e.t === 'l').map(e => e.i))) {
        const Q = paths(net, from, { ...c, ban: new Set([i]) });
        if (!to.some(n => Q.D[n] < Infinity)) (why.get(i) || why.set(i, new Set()).get(i)).add(b);
      }
    }
  }
  return why;
}
// Wat blokkeert de weg van een punt naar huis? Eerst de dichte liften, en als die het niet verklaren de dichte pistes.
export function blockers(net, from, base, c) {
  const home = (kind, open) => { const P = paths(net, [from], { ...c, st: { ...c.st, [kind]: c.st[kind].map((s, i) => open(i) ? 'open' : s) } }); return base.some(b => P.D[b] < Infinity); };
  const lifts = net.lifts.filter((l, i) => c.st.lift[i] === 'closed' && home('lift', j => j === i)).map(l => l.nm);
  if (lifts.length) return lifts;
  const nm = i => `piste ${net.trails[i].no} ${net.trails[i].nm}`.replace('  ', ' ');
  return [...new Set(net.trails.map((t, i) => i).filter(i => c.st.trail[i] === 'closed').map(nm))].filter(n => home('trail', i => nm(i) === n));
}
// Kans op een rij, alleen op basis van feiten. Nooit minuten: die zijn niet gemeten.
export function queue(net, i, c, t) {
  const l = net.lifts[i], why = []; let s = 0;
  const only = c.neck?.get(i);
  if (only) { s += 2; why.push('enige lift richting ' + [...only].slice(0, 2).join(' en ')); }
  const foot = net.nodes[l.s[0]], near = net.lifts.filter((o, j) => j !== i && c.st.lift[j] === 'closed' && o.ty !== 'sleep' && dist(net.nodes[o.s[0]], foot) < 200);
  if (near.length) { s += 1; why.push(near.map(o => o.nm).join(' en ') + (near.length > 1 ? ' ernaast zijn dicht' : ' ernaast is dicht')); }
  if (l.cap && l.cap < 1500 && l.ty !== 'sleep') { s += 1; why.push(`kleine capaciteit (${l.cap} per uur)`); }
  const valley = Object.values(net.base).some(b => b.includes(l.s[0]));
  if (valley && t >= 9 * 60 && t < 10 * 60 + 30) { s += 1; why.push('ochtendspits in het dal'); }
  if (only && t >= 14 * 60 + 30 && t < 15 * 60 + 45) { s += 1; why.push('iedereen gaat nu terug'); }
  return { level: s >= 3 ? 2 : s >= 2 ? 1 : 0, why };
}

// ---------- tweede weerbericht ----------
// Zet antwoorden van MET Norway (locationforecast) in de vorm die de app van Open-Meteo kent. Windstoten en de wind op hoogte geeft die dienst hier niet, en over gisteren zegt hij niets: dat blijft null.
export function metWeer(list) {
  const F = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }), R = list.map(j => j.properties.timeseries.filter(u => u.data.next_1_hours));
  const van = R.map(r => r[0]?.time ?? '').sort().at(-1); if (!van || R.some(r => !r.length)) throw Error('weer');      // alle plekken laten beginnen bij hetzelfde uur
  return R.map(r => { const U = r.filter(u => u.time >= van), d = U.map(u => u.data.instant.details), leeg = U.map(() => null);
    return { time: U.map(u => F.format(new Date(u.time)).replace(' ', 'T')), T: d.map(x => x.air_temperature ?? null), P: U.map((u, i) => i ? U[i - 1].data.next_1_hours.details?.precipitation_amount ?? null : null), c: d.map(x => x.cloud_area_fraction ?? null), g: leeg, h: leeg, d: leeg }; });   // neerslag hoort bij Open-Meteo bij het uur dat voorbij is, hier bij het uur dat komt
}

// ---------- afdalingen ----------
const sameRun = (x, t) => x?.t === 'p' && x.d === t.d && x.no === t.no && (t.no !== '' || x.nm === t.nm);
export const steps = (net, path) => {
  const r = [];
  for (const e of path) {
    const last = r.at(-1);
    if (e.t === 'p') { const t = net.trails[e.i]; if (sameRun(last, t)) { last.len += t.len; last.ids.push(e.i); } else r.push({ t: 'p', no: t.no, nm: t.nm, d: t.d, len: t.len, ids: [e.i] }); }
    else if (e.t === 'l') { if (last?.t !== 'l' || last.i !== e.i) r.push({ t: 'l', i: e.i, nm: net.lifts[e.i].nm, ...(e.af ? { af: true } : {}), ...(e.back ? { back: true } : {}) }); }
    else r.push({ t: 'w', len: net.walks[e.i].len });
  }
  // korte verbindingsstukjes horen bij het vorige of volgende stuk
  const s = r.filter((x, i) => x.t !== 'p' || x.len >= 120 || r.length < 3 || !(r[i - 1]?.t === 'p' || r[i + 1]?.t === 'p'));
  return s.reduce((o, x) => { const l = o.at(-1); if (x.t === 'p' && sameRun(l, x)) { l.len += x.len; l.ids.push(...x.ids); } else o.push({ ...x }); return o; }, []);
};
// c: { st, allow, t, day, sun(i,min), weather(ele,min,[lat,lon]), sneeuw(i,min) uit sneeuw.js, done:Set, late, neck }
export function descents(net, start, c) {
  const board = net.nodes.map(() => []);
  net.lifts.forEach((l, i) => { if (c.st.lift[i] !== 'closed') { board[l.s[0]].push(i); if (l.both) board[l.s.at(-1)].push(i); } });
  const T = i => net.trails[i], S = (i, t) => c.sun?.(i, t), best = (a, b) => a.early - b.early || a.level - b.level || (net.lifts[a.i].ty === 'sleep') - (net.lifts[b.i].ty === 'sleep');
  const costs = [
    null,
    (e, m, t) => m * (e.t === 'p' ? 1 + 2.5 * (1 - (S(e.i, c.t + t) ?? 1)) : 1),
    (e, m) => m * (e.t === 'p' && c.done.has(T(e.i).id) ? 3 : 1),
    (e, m) => m * (e.t === 'p' && T(e.i).d === 'b' ? 1.9 : 1),
    (e, m) => m * (e.t === 'p' && T(e.i).d !== 'b' ? 1.9 : 1),
  ];
  const found = new Map();
  for (const cost of costs) {
    const P = paths(net, [start], c, { lifts: false, cost });
    net.nodes.forEach((_, n) => {
      if (n === start || !board[n].length || P.D[n] === Infinity) return;
      const path = P.to(n), key = path.map(e => e.t + e.i).join();
      if (!found.has(key)) found.set(key, { path, end: n });
    });
  }
  const list = [], tiny = [];
  for (const o of found.values()) {
    let len = 0, min = 0, sun = 0, inc = 0, sunny = true, sn = [], fresh = 0, unk = 0, ele = 0, la = 0, lo = 0;
    for (const e of o.path) {
      const m = emin(net, e, RULES.ski, 0);
      if (e.t === 'p') {
        const t = T(e.i), s = S(e.i, c.t + min + m / 2); len += t.len;
        if (s == null) sunny = false; else sun += s * t.len;
        const q = c.sneeuw?.(e.i, c.t + min + m / 2); sn = q && sn ? [...sn, ...q] : null;
        if (!c.done.has(t.id)) fresh += t.len;
        if (c.st.trail[e.i] === 'unknown') unk += t.len;
        const [p, r] = [net.nodes[t.a], net.nodes[t.b]]; ele += (p[2] + r[2]) / 2 * t.len; la += (p[0] + r[0]) / 2 * t.len; lo += (p[1] + r[1]) / 2 * t.len;
      }
      min += m;
    }
    const drop = net.nodes[start][2] - net.nodes[o.end][2];
    if (!len) continue;
    const q = board[o.end].map(i => ({ i, ...queue(net, i, c, c.t + min) })).map(q => ({ ...q, early: c.t + min < opens(net, q.i, c.day) })).sort(best);
    const w = c.weather?.(ele / len, c.t + min / 2, [la / len, lo / len]) ?? null, s = sunny ? sun / len : null;
    (len < 250 || drop < 40 ? tiny : list).push({ ...o, len, min, drop, sun: s, real: s == null ? null : s * (1 - .85 * (w?.cloud ?? 0)), w, snow: samen(sn), fresh: fresh / len, unknown: unk / len, lifts: q,
      slack: c.late ? (c.late[o.end] < 0 ? -Infinity : c.late[o.end] - (c.t + min)) : null, steps: steps(net, o.path) });
  }
  if (!list.length) list.push(...tiny);                                                       // een kort stukje naar een andere lift noemen we alleen als er niets anders is
  // bijna dezelfde afdalingen samenvoegen. Eindigt de tweeling bij een andere lift, dan noemen we beide liften.
  list.sort((a, b) => b.len - a.len);
  const keep = [];
  for (const o of list) {
    const k = keep.find(k => overlap(net, k, o) > .8 && Math.abs(k.len - o.len) < 500);
    if (!k) { keep.push(o); continue; }
    if (k.end !== o.end) { for (const l of o.lifts) if (!k.lifts.some(x => x.i === l.i)) k.lifts.push(l); k.lifts.sort(best); }
    else if ((o.sun ?? 0) + o.fresh - .03 * o.steps.length > (k.sun ?? 0) + k.fresh - .03 * k.steps.length) { const lifts = [...o.lifts, ...k.lifts.filter(l => !o.lifts.some(x => x.i === l.i))].sort(best); keep[keep.indexOf(k)] = { ...o, lifts }; }
  }
  return keep;
}
export function overlap(net, a, b) {   // deel van de kortste afdaling dat ook in de andere zit
  const ids = new Set(a.path.filter(e => e.t === 'p').map(e => e.i));
  return b.path.filter(e => e.t === 'p' && ids.has(e.i)).reduce((s, e) => s + net.trails[e.i].len, 0) / Math.min(a.len, b.len);
}
// focus: Set van 'zon' | 'sneeuw' | 'rustig' | 'nieuw'. Zonder keuze telt de sneeuw het zwaarst.
export function rank(net, list, focus = new Set()) {
  const W = { sneeuw: 1.4, zon: 1, rustig: .5, nieuw: .7 };
  for (const o of list) {
    const v = { zon: o.real, sneeuw: o.snow ? o.snow.q / 10 : null, rustig: 1 - o.lifts[0].level / 2, nieuw: o.fresh };
    let s = 0, tot = 0;
    for (const k in W) if (v[k] != null) { const g = W[k] * (focus.has(k) ? 5 : 1); s += g * v[k]; tot += g; }
    o.score = s / tot + .12 * Math.min(1, o.len / 3000) - .1 * o.unknown - .02 * Math.max(0, o.steps.length - 3) - (o.lifts[0].early ? .35 : 0) - (o.slack != null && o.slack < 0 ? 1 : 0);
  }
  // telkens de beste kiezen die niet te veel op de vorige keuzes lijkt
  const rest = [...list], out = [];
  while (rest.length) {
    const v = rest.map(o => o.score - .3 * Math.max(0, ...out.map(k => overlap(net, k, o)))), i = v.indexOf(Math.max(...v));
    out.push(...rest.splice(i, 1));
  }
  return out;
}

// ---------- liftgeschiedenis ----------
// Op hoeveel dagen van dit seizoen stond een lift dicht toen LiftRadar keek (rond 08:20, 09:40 en 13:40)? Telt vanaf het moment dat hij
// voor het eerst open was. now = '2026-12-27T14:05', Oostenrijkse tijd. Geeft { naam: [dagen dicht, dagen geteld] }.
export function closedDays(files, now, read) {
  if (read) now = [now, new Date(Date.parse(read.slice(0, 16) + 'Z') + 27e5).toISOString().slice(0, 16)].sort()[0];   // niet verder tellen dan de laatste keer dat LiftRadar keek. We kijken ruim een half uur na zo'n moment, vandaar 45 minuten speling
  const out = {}, y = +now.slice(0, 4), season = `${now.slice(5, 7) < '07' ? y - 1 : y}-11-01`;
  for (const { lifts, changes: c } of files) for (const l of lifts) {
    const ev = c.time.map((t, i) => [t.slice(0, 16), c.status[i], c.lift[i]]).filter(e => e[2] === l.id).sort((a, b) => a[0] < b[0] ? -1 : 1);
    const first = ev.find(e => e[1] === 'open' && e[0] >= season)?.[0]; let shut = 0, days = 0;
    for (let d = first?.slice(0, 10); d && d <= now.slice(0, 10); d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) {
      const seen = ['T09:00', 'T10:15', 'T14:15'].map(h => d + h).filter(t => t >= first && t <= now).map(t => ev.findLast(e => e[0] <= t)[1]);
      if (seen.length) days++; if (seen.includes('closed')) shut++;
    }
    if (days) out[l.name] = [shut, days];
  }
  return out;
}

// ---------- hutten ----------
const WD = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
// Is de hut op deze dag dicht? 'hut' = zegt de hut zelf, 'osm' = volgens OpenStreetMap ("Tu-Su 09:00-17:00"), '' = niet dat ik weet.
export function hutClosed(h, day) {
  const d = new Date(day + 'T12:00Z').getUTCDay();
  if (h.open || h.dicht) return (h.dicht || []).some(x => x === d || x === day) ? 'hut' : '';
  if (!/^[A-Z][a-z]/.test(h.oh || '')) return '';
  return h.oh.split(' ')[0].split(',').some(x => { const [a, b = a] = x.split('-').map(y => WD.indexOf(y)); return a >= 0 && (a <= b ? d >= a && d <= b : d >= a || d <= b); }) ? '' : 'osm';
}
// Hoe kom je bij elke hut, vanaf waar je nu bent?
export function lunch(net, start, c, { max = 60 } = {}) {
  const cost = gentle(net), P = paths(net, [start].flat(), c, { cost }), r = [];
  net.huts.forEach((h, i) => {
    let w = Infinity, m = Infinity, end = null, part = null, tot = null;
    for (const k of h.t) {                                     // alle pistes langs de hut: één open piste is genoeg
      const t = net.trails[k]; if (c.st.trail[k] === 'closed' || c.allow[t.d] === false || P.T[t.a] === Infinity) continue;
      let best = Infinity, at = 0, run = 0, n = 0;
      t.g.forEach((p, j) => { if (j) run += dist(t.g[j - 1], p); const d = dist(p, [h.lat, h.lon]); if (d < best) { best = d; at = run; n = j; } });
      const q = at / RULES.ski / 60 + best / 60, x = P.D[t.a] + cost({ t: 'p', i: k }, q); if (x < w) { w = x; m = P.T[t.a] + q; end = t.a; part = k; tot = { j: n, len: at }; }
    }
    const near = dist(net.nodes[h.n], [h.lat, h.lon]);
    if (near < 130 && P.D[h.n] + near / 60 < w) { m = P.T[h.n] + near / 60; end = h.n; part = tot = null; }
    if (m > max) return;
    const path = P.to(end);
    r.push({ i, h, min: m, path, last: part, tot, lifts: new Set(path.filter(e => e.t === 'l').map(e => e.i)).size });
  });
  return r;
}
// De route naar één hut, tot aan de hut: van de laatste piste telt alleen het stuk erboven. null = geen open route.
// start: één punt, of meer als je nog in het dal bent. voor: de lift waar je in zit of zo in stapt, die staat dan als eerste stap in de route.
export function naarHut(net, start, c, i, voor = []) {
  const x = lunch({ ...net, huts: [net.huts[i]] }, start, c, { max: 600 })[0]; if (!x) return null;
  const tot = x.last != null && x.tot.len >= 30 ? { i: x.last, ...x.tot } : null, p = [...voor, ...x.path, ...tot ? [{ t: 'p', i: x.last }] : []], st = steps(net, p), l = st.at(-1);
  if (tot && l?.ids?.at(-1) === tot.i) l.len -= net.trails[tot.i].len - tot.len;
  return { p, st, tot, min: x.min, eind: x.last != null ? net.trails[x.last].b : net.huts[i].n };
}
// Zoeken op wat er van een hut bekend is. Elk woord moet erin staan, accenten en hoofdletters doen er niet toe.
const kaal = s => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z0-9 ]/g, '');
export function zoekHutten(net, q, over) {
  const w = kaal(q).split(' ').filter(Boolean); return net.huts.map((h, i) => i).filter(i => { const h = net.huts[i], t = kaal([h.nm, ...over(h)].filter(Boolean).join(' ')); return !h.bar && w.every(x => t.includes(x)); });
}

// ---------- waar ben ik ----------
export function onLine(p, g) {        // afstand tot een lijn, en hoe ver langs de lijn (0..1)
  let best = Infinity, at = 0, run = 0; const k = Math.cos(47.32 * rad), tot = g.slice(1).reduce((s, q, j) => s + dist(g[j], q), 0);
  for (let j = 0; j + 1 < g.length; j++) {
    const ax = g[j][1] * k, ay = g[j][0], bx = g[j + 1][1] * k, by = g[j + 1][0], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const f = L ? Math.max(0, Math.min(1, ((p[1] * k - ax) * dx + (p[0] - ay) * dy) / L)) : 0, q = [ay + dy * f, (ax + dx * f) / k], d = dist(p, q), s = dist(g[j], g[j + 1]);
    if (d < best) { best = d; at = run + f * s; } run += s;
  }
  return { d: best, f: tot ? at / tot : 0 };
}
// fixes: [{lat, lon, t(ms), acc}], nieuwste laatst. Geeft een plek met zekerheid, plus de liften in de buurt.
export function locate(net, fixes) {
  const p = fixes.at(-1); if (!p) return null;
  const here = [p.lat, p.lon], tol = Math.max(45, Math.min(120, (p.acc || 20) * 1.5));
  const lifts = net.lifts.map((l, i) => ({ i, ...onLine(here, l.g) })).sort((a, b) => a.d - b.d);
  const trails = net.trails.map((t, i) => ({ i, ...onLine(here, t.g) })).sort((a, b) => a.d - b.d);
  if (lifts[0].d > 3000 && trails[0].d > 3000) return { kind: 'ver', near: [] };
  const old = fixes.find(f => p.t - f.t < 90e3 && dist([f.lat, f.lon], here) > 25), near = lifts.filter(l => l.d < 400).slice(0, 4).map(l => l.i);
  if (old) {
    for (const l of lifts.filter(l => l.d < tol)) {
      const o = onLine([old.lat, old.lon], net.lifts[l.i].g); if (o.d > tol) continue;
      const L = net.lifts[l.i], moved = dist([old.lat, old.lon], here), along = (l.f - o.f) * L.g.slice(1).reduce((s, q, j) => s + dist(L.g[j], q), 0);
      if (along / moved > .85) return { kind: 'lift', i: l.i, sure: true, f: l.f, near };
      if (L.both && -along / moved > .85) return { kind: 'lift', i: l.i, sure: true, back: true, f: l.f, near };
    }
    if (trails[0].d < 60) return { kind: 'piste', i: trails[0].i, sure: true, near };
  }
  if (lifts[0].d < tol) return { kind: 'lift', i: lifts[0].i, sure: false, f: lifts[0].f, near };
  if (trails[0].d < 120) return { kind: 'piste', i: trails[0].i, sure: false, near };
  return { kind: 'buiten', near };
}
// Nog niet op de berg: met welke liften kom je vanuit een dorp omhoog? Geen sleepliften, die zijn in het dal om te oefenen.
export const dalLiften = (net, nm) => net.lifts.map((l, i) => i).filter(i => { const l = net.lifts[i], a = net.nodes[l.s[0]]; return l.ty !== 'sleep' && a[2] < RULES.dal && net.base[nm].some(b => dist(a, net.nodes[b]) < RULES.dorp); });
// Een plek naast de pistes: het dichtstbijzijnde dalstation, met wat daar vlakbij ligt. null als je hoger op de berg bent.
export function bijDal(net, p) {
  const n = net.nodes.reduce((a, b) => dist(p, b) < dist(p, a) ? b : a); if (n[2] >= RULES.dal) return null;
  const A = net.lifts.map((l, i) => ({ i, d: dist(p, net.nodes[l.s[0]]), a: net.nodes[l.s[0]] })).filter(x => x.a[2] < RULES.dal && net.lifts[x.i].ty !== 'sleep').sort((a, b) => a.d - b.d), l = A.filter(x => dist(x.a, A[0].a) < RULES.dorp).map(x => x.i);
  return { nm: Object.keys(net.base).find(b => dalLiften(net, b).includes(l[0])) ?? null, l };
}
export const startOf = (net, loc) => loc.kind === 'lift' ? (loc.back ? net.lifts[loc.i].s[0] : net.lifts[loc.i].s.at(-1)) : loc.kind === 'piste' ? net.trails[loc.i].b : loc.n;
