// node test/core.test.mjs   Rekent met het echte netwerk en de echte liftstand van 25-12-2026, 09:41 en 13:41.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../js/core.js'; import { APP, now, want } from '../tools/versie.mjs'; import { existsSync } from 'node:fs'; import * as G from '../js/gpx.js'; import * as B from '../js/gebied.js'; import * as Z from '../js/zicht.js'; import * as Sn from '../js/sneeuw.js'; import { skiDay, toGpx, trace } from './skidag.mjs'; import { Terrain, RASTER, sunPos, when } from '../js/terrain.js'; import { veeg } from '../js/berg3d.js';
const J = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const net = C.makeNet(J('../data/net.json')), today = J('./liftstand.json'), midday = J('./liftstand-middag.json').files;
const L = nm => { const i = net.lifts.findIndex(l => l.nm === nm); assert(i >= 0, nm); return i; };
const all = { b: true, r: true, z: true }, home = net.base.Alpendorf;
const ctx = (st, t, x = {}) => { const c = { st, allow: all, t, done: new Set(), sun: () => .5, weather: () => null, ...x }; c.neck = C.bottlenecks(net, c); c.late = C.latest(net, home, c); return c; };
const openAll = { lift: net.lifts.map(() => 'open'), trail: net.trails.map(() => 'open') };
const show = process.argv.includes('-v'), log = (...a) => show && console.log(...a);
const line = o => `${o.steps.map(s => s.t === 'p' ? s.no + (s.no ? ' ' : '') + s.nm : s.t).join(' > ')} | ${(o.len / 1000).toFixed(1)} km ${o.drop} m ${o.min.toFixed(0)} min -> ${o.lifts.map(l => net.lifts[l.i].nm + '(' + l.level + ')').join('/')} | speling ${o.slack}`;
const keys = [...new Set(net.trails.flatMap(t => t.k))].filter(k => !k.startsWith('lift:')), file = shut => ({ lifts: net.lifts.map(l => ({ name: l.k, status: 'open' })), slopes: keys.map(k => ({ name: k.split('#')[0], difficulty: k.split('#')[1], status: k === shut ? 'closed' : 'open' })) });
const RULES_CLOSE = C.RULES.close; let n = 0; const test = (nm, f) => { f(); n++; log('ok', nm); };

test('status: alle grote liften van Snow Space krijgen een echte status', () => {
  const st = C.readStatus(net, [today]); const miss = net.lifts.filter((l, i) => st.lift[i] === 'unknown').map(l => l.nm);
  log('onbekend:', miss); assert(miss.every(m => /Shuttle|Panorama/.test(m)), miss.join());
  const u = {}; net.trails.forEach((t, i) => { if (st.trail[i] === 'unknown') u[t.no + ' ' + t.nm] = (u[t.no + ' ' + t.nm] || 0) + t.len; }); log('pistes onbekend:', u);
  for (const [nm, s] of [['Strassalmbahn', 'closed'], ['Sonntagskogelbahn 3', 'closed'], ['Sonntagskogelbahn 2', 'open'], ['Rote 8er 1', 'closed'], ['G-Link', 'open'], ['Topliner', 'closed']]) assert.equal(st.lift[L(nm)], s, nm);
});
test('alles open: dorpen zijn verbonden, ook terug vanaf Kleinarl', () => {
  const c = ctx(openAll, 600);
  for (const a of ['Alpendorf', 'Wagrain', 'Flachau', 'Kleinarl']) for (const b of ['Alpendorf', 'Wagrain', 'Flachau', 'Kleinarl']) if (a !== b) { const P = C.paths(net, net.base[a], c), m = Math.min(...net.base[b].map(i => P.D[i])); log(a, '->', b, m.toFixed(0)); assert(m < 200, a + b); }
});
test('liftstand vanochtend: Alpendorf is op ski\'s afgesneden, en de app weet waardoor', () => {
  const c = ctx(C.readStatus(net, [today]), 600), P = C.paths(net, home, c);
  assert(net.base.Wagrain.every(b => P.D[b] === Infinity));
  const g = net.lifts[L('Grafenbergbahn 2')].s.at(-1); assert(c.late[g] < 0); const b = C.blockers(net, g, home, c); log('blokkade:', b); assert(b.includes('Strassalmbahn'));
});
test('liftstand van 13:41: elke lift en bijna elke piste heeft een status', () => {
  const st = C.readStatus(net, midday); assert(!st.lift.includes('unknown'), net.lifts.filter((l, i) => st.lift[i] === 'unknown').map(l => l.nm).join());
  const km = net.trails.reduce((s, t, i) => s + (st.trail[i] === 'unknown' ? t.len : 0), 0) / 1000; log('km onbekend', km); assert(km < 5, km + ' km onbekend');
  const have = new Set(midday.flatMap(f => f.slopes.map(s => s.name + '#' + s.difficulty))), miss = net.trails.flatMap(t => t.k).filter(k => k.startsWith('lift:') ? !net.lifts.some(l => l.k === k.slice(5)) : !have.has(k)); assert(!miss.length, [...new Set(miss)].join());
});
test('liftstand van 13:41: vanaf elke open lift is er een weg terug naar elk dorp', () => {
  const st = C.readStatus(net, midday); for (const v of Object.keys(net.base)) { const late = C.latest(net, net.base[v], { st, allow: all }), no = net.lifts.filter((l, i) => st.lift[i] !== 'closed' && late[l.s.at(-1)] < 0).map(l => l.nm); assert.deepEqual(no, ['Rote 8er 1'], v); }   // daar is de tweede sectie dicht
});
test('dalafdaling dicht: dan met de lift omlaag, maar nooit als gewone afdaling', () => {
  const st = { lift: openAll.lift, trail: net.trails.map(t => net.base.Alpendorf.includes(t.b) ? 'closed' : 'open') }, c = { st, allow: {} }, G = net.lifts[L('Gondel Alpendorf')], ski = C.latest(net, net.base.Alpendorf, c), down = C.latest(net, net.base.Alpendorf, { ...c, af: true });
  assert.deepEqual(net.lifts.filter(l => l.af).map(l => l.nm).sort(), ['Achterjet', 'Champion Shuttle', 'Flying Mozart 1', 'Flying Mozart 2', 'Gernkogelbahn', 'Gondel Alpendorf', 'Grafenbergbahn 1', 'Grafenbergbahn 2', 'Kogelalmbahn', 'Obergassalmbahn', 'Rote 8er 1', 'Rote 8er 2', 'Spacejet 1', 'Starjet 1', 'Starjet 2', 'Strassalmbahn', 'Sunshine Shuttle'], 'zoals op snow-space.com en shuttleberg.com');
  for (const nm of ['Gondel Alpendorf', 'Achterjet', 'Flying Mozart 2']) { const s = net.lifts[L(nm)].s.at(-1); assert(ski[s] < 0 && down[s] > 14 * 60, nm); }
  const s = G.s.at(-1), P = C.paths(net, [s], { ...c, af: true }), p = P.to(net.base.Alpendorf.map(b => [P.D[b], b]).sort((a, b) => a[0] - b[0])[0][1]); log(C.steps(net, p).map(x => x.nm + (x.af ? ' omlaag' : ''))); assert(p.some(e => e.af) && Math.abs(C.leaveBy(net, p) - (16 * 60 - 6)) < 1, 'instappen vóór sluiting, met 6 minuten speling');
  // zoals LiftRadar het meldt: de hele piste met dat nummer dicht, tot boven toe
  for (const dorp of ['Alpendorf', 'Wagrain', 'Flachau']) { const B = net.base[dorp], nos = new Set(net.trails.filter(t => B.includes(t.b) && !B.includes(t.a)).map(t => t.no)), x = { st: { lift: openAll.lift, trail: net.trails.map(t => nos.has(t.no) ? 'closed' : 'open') }, allow: {} }, a = C.latest(net, B, x), b = C.latest(net, B, { ...x, af: true });
    for (const l of net.lifts) if (!['Hahnbaumlift', 'Lacknerlift'].includes(l.nm)) assert(a[l.s.at(-1)] < 0 && b[l.s.at(-1)] > 13.5 * 60, `${dorp} ${l.nm}`); }
  for (const l of net.lifts) for (const o of C.descents(net, l.s.at(-1), ctx(openAll, 640))) for (const q of o.lifts) assert(net.lifts[q.i].s[0] === o.end || net.lifts[q.i].both || o.lifts.length > 1, 'afdaling eindigt nooit boven aan een lift om omlaag te gaan');
});
test('uiterste vertrektijd hoort bij de route die je ziet', () => { for (const l of net.lifts) for (const dorp of ['Alpendorf', 'Wagrain', 'Flachau']) {
  const s = l.s.at(-1), c = { st: openAll, allow: {} }, P = C.paths(net, [s], c, { cost: C.gentle(net) }), t = net.base[dorp].filter(b => P.D[b] < Infinity).sort((a, b) => P.D[a] - P.D[b])[0], late = C.latest(net, net.base[dorp], c)[s];
  if (t == null) { assert(late < 0, `${l.nm} ${dorp}`); continue; } const d = late - C.leaveBy(net, P.to(t)); assert(d > -1e-6 && d < 8, `${l.nm} ${dorp} ${d}`);
} });
test('één dichte piste blokkeert de terugweg alleen waar de pistekaart geen andere weg heeft', () => {
  const only = ['17 Abfahrt Flying Mozart', '22 Grafenberg Abfahrt 1', '24 Hachau Abfahrt', '25 Spathkogel', '5a Zeitmessstrecke'], cut = new Set();
  const lost = shut => { const st = C.readStatus(net, [file(shut)]); return Object.values(net.base).reduce((n, b) => { const late = C.latest(net, b, { st, allow: all }); return n + net.lifts.filter(l => late[l.s.at(-1)] < 0).length; }, 0); }, none = lost('');
  for (const k of keys) if (lost(k) > none) cut.add(k.split('#')[0]);
  assert.deepEqual([...cut].sort(), only.sort());
});
test('dichte piste op de terugweg wordt genoemd', () => {
  const st = { ...openAll, trail: net.trails.map(t => t.k.length === 1 && t.k[0].startsWith('17 ') ? 'closed' : 'open') }, c = ctx(st, 600), top = net.lifts[L('Achterjet')].s.at(-1);
  assert(c.late[top] < 0); assert.deepEqual(C.blockers(net, top, home, c), ['piste 17 Flying Mozart']);
});
test('status: twijfel blijft onbekend, andere moeilijkheid wordt herkend, eigen melding wint', () => {
  const pair = net.trails.findIndex(t => t.eens), f = v => C.readStatus(net, [{ lifts: [], slopes: net.trails[pair].k.map((k, i) => ({ name: k.split('#')[0], difficulty: k.split('#')[1], status: v[i] })) }]).trail[pair];
  assert.deepEqual([f(['open', 'open']), f(['closed', 'closed']), f(['open', 'closed'])], ['open', 'closed', 'unknown']);
  const w = net.trails.findIndex(t => t.nm === 'Skiweg Rote 8er'); for (const d of ['easy', 'intermediate']) assert.equal(C.readStatus(net, [{ lifts: [], slopes: [{ name: '12 Skiweg Rote 8er', difficulty: d, status: 'closed' }] }]).trail[w], 'closed', d);
  const p = net.trails.findIndex(t => t.k.join() === 'lift:Panorama Link'), own = C.readStatus(net, midday, { 'Panorama Link': 'closed' }); assert.equal(own.lift[L('Panorama Link')], 'closed'); assert.equal(own.trail[p], 'closed');
});
test('eigen melding geldt voor één piste en één kleur, niet voor gedeelde stukken', () => {
  const key = (no, d) => C.runKey(net.trails.find(t => t.no === no && t.d === d)), top = net.lifts[L('Gernkogelbahn')].s.at(-1), late = own => ctx(C.readStatus(net, [file('')], own), 600).late[top];
  assert.notEqual(key('36', 'b'), key('36', 'r')); for (const k of [key('36', 'b'), key('35', 'b'), key('35', 'r')]) { const st = C.readStatus(net, [file('')], { [k]: 'closed' }); assert(net.trails.some((t, i) => C.runKey(t) === k && st.trail[i] === 'closed'), k); assert(late({ [k]: 'closed' }) > 0, k); }
  assert(late({ [key('36', 'b')]: 'closed', [key('36', 'r')]: 'closed' }) < 0);
  const nameless = net.trails.filter(t => !t.no && !t.nm), st = C.readStatus(net, [file('')], { [C.runKey(nameless[0])]: 'closed' }); assert.equal(nameless.filter(t => st.trail[net.trails.indexOf(t)] === 'closed').length, 1);
});
test('begintijd: Alpendorf vanaf 8 januari om 08:00', () => { const g = L('Gondel Alpendorf'); assert.equal(C.hm(C.opens(net, g, '2026-12-27')), '08:30'); assert.equal(C.hm(C.opens(net, g, '2027-01-08')), '08:00'); assert.equal(C.hm(C.opens(net, L('Strassalmbahn'), '2027-01-08')), '09:00'); });
test('sluiting: vanaf 1 februari een kwartier later, ook volgend seizoen, en de Shuttleberg-pistes eerder', () => {
  for (const [d, t] of [['2026-12-26', '16:00'], ['2027-01-31', '16:00'], ['2027-02-01', '16:15'], ['2027-04-04', '16:15'], ['2027-12-04', '16:00'], ['2028-02-01', '16:15']]) assert.equal(C.hm(C.tijden(d, 'Alpendorf').close), t, d);
  assert.equal(C.hm(C.tijden('2026-12-26', 'Kleinarl').eind), '16:30'); assert.equal(C.hm(C.tijden('2026-12-26', 'Wagrain').eind), '17:00');
  const top = net.lifts[L('Achterjet')].s.at(-1), late = d => C.latest(net, home, { st: openAll, allow: all, ...C.tijden(d, 'Alpendorf') })[top]; assert.equal(Math.round(late('2027-02-10') - late('2027-01-10')), 15);
});
test('stand van het skigebied gaat voor als hij nieuwer is, en LiftRadar vult aan', () => {
  const nieuw = { lifts: [{ name: 'Strassalmbahn', status: 'open' }], slopes: [{ name: '17 Abfahrt Flying Mozart', difficulty: 'intermediate', status: 'closed' }] }, i = L('Strassalmbahn'), g = L('G-Link'), p = net.trails.findIndex(t => t.k.length === 1 && t.k[0].startsWith('17 '));
  const a = C.readStatus(net, [nieuw, today]), b = C.readStatus(net, [today, nieuw]), oud = C.readStatus(net, [today]);
  assert.deepEqual([a.lift[i], b.lift[i], oud.lift[i]], ['open', 'closed', 'closed']); assert.equal(a.lift[g], oud.lift[g]); assert.equal(a.trail[p], 'closed');
  const zelfde = C.readStatus(net, [today, today]); assert.deepEqual(zelfde, oud, 'twee keer hetzelfde verandert niets');
});
test('terugweg: hoe verder weg, hoe eerder je weg moet', () => {
  const c = ctx(openAll, 600), v = b => Math.max(...net.base[b].map(i => c.late[i])); log('uiterste vertrek', Object.fromEntries(Object.keys(net.base).map(b => [b, C.hm(v(b))])));
  assert(v('Flachau') < v('Wagrain') && v('Wagrain') < RULES_CLOSE && v('Flachau') > 12 * 60 && v('Kleinarl') < v('Wagrain'));
});
test('weg naar huis mijdt zwart als er een alternatief is', () => {
  const c = ctx(openAll, 840); for (const nm of ['Achterjet', 'Grafenbergbahn 2', 'Flying Mozart 2', 'Sonntagskogelbahn 2']) { const P = C.paths(net, [net.lifts[L(nm)].s.at(-1)], c, { cost: C.gentle(net) }), t = home.slice().sort((a, b) => P.D[a] - P.D[b])[0], st = C.steps(net, P.to(t)); log(nm, P.T[t].toFixed(0), st.map(s => s.no || s.nm).join(' ')); assert(st.every(s => s.d !== 'z'), nm); }
});
test('knelpunten', () => { const c = ctx(openAll, 600); const k = [...c.neck].map(([i, s]) => net.lifts[i].nm + ': ' + [...s]); log(k); assert(c.neck.has(L('Strassalmbahn')) && c.neck.has(L('G-Link')) && !c.neck.has(L('Hirschkogelbahn'))); });
test('afdalingen vanaf elke lift kloppen', () => {
  for (const st of [openAll, C.readStatus(net, [today])]) { const c = ctx(st, 640); net.lifts.forEach((l, i) => { if (st.lift[i] === 'closed') return; const o = C.rank(net, C.descents(net, l.s.at(-1), c)); log('\n' + l.nm); o.slice(0, 3).forEach(x => log('  ', x.score.toFixed(2), line(x)));
    for (const x of o) { x.path.reduce((p, e) => { assert.equal(p, e.a); return e.b; }, l.s.at(-1)); assert(x.lifts.every(q => st.lift[q.i] !== 'closed')); assert(x.path.every(e => e.t !== 'p' || st.trail[e.i] !== 'closed')); assert(x.len > 0 && x.min > 0); } }); }
});
test('kleuren: zwart blijft zwart', () => {
  const km = { b: 0, r: 0, z: 0 }; for (const t of net.trails) { assert(t.d in km, t.d); km[t.d] += t.len / 1000; } log(km); assert(km.z > 6 && km.r > 50 && km.b > 35);
  for (const nm of ['Hexenschuss', 'Stegbach', 'Habergeiss-Ritt', 'Giftabfahrt', 'Steilhang Mulde', 'Champion Piste']) assert(net.trails.filter(t => t.nm === nm).every(t => t.d === 'z') && net.trails.some(t => t.nm === nm), nm + ' moet zwart zijn');
});
test('kleurkeuze: zonder zwart geen zwart', () => { const c = ctx(openAll, 640, { allow: { b: true, r: true, z: false } }); for (const l of net.lifts) for (const o of C.descents(net, l.s.at(-1), c)) assert(o.path.every(e => e.t !== 'p' || net.trails[e.i].d !== 'z')); });
test('vroeg op de dag: lift die nog dicht is komt niet bovenaan', () => { const c = ctx(openAll, 500), o = C.rank(net, C.descents(net, net.lifts[L('Gondel Alpendorf')].s.at(-1), c)); assert(!o[0].lifts[0].early); assert(o.some(x => x.lifts[0].early)); });
test('gps herkent de lift waarin je omhoog gaat', () => {
  let ok = 0, tot = 0; for (const [i, l] of net.lifts.entries()) { const g = l.g, a = g[0], b = g.at(-1), at = f => ({ lat: a[0] + (b[0] - a[0]) * f + 1e-4, lon: a[1] + (b[1] - a[1]) * f, acc: 15 });
    const r = C.locate(net, [{ ...at(.4), t: 0 }, { ...at(.5), t: 45e3 }]); tot++; if (r.kind === 'lift' && r.i === i && !r.back) ok++; else log('gemist', l.nm, r.kind, r.i != null && r.kind === 'lift' ? net.lifts[r.i].nm : ''); }
  log('lift herkend', ok, 'van', tot); assert(ok >= tot - 2);
});
test('lunch: bereikbare hutten met reistijd', () => { const c = ctx(openAll, 720), r = C.lunch(net, net.lifts[L('Buchaubahn')].s.at(-1), c).sort((a, b) => a.min - b.min); log(r.slice(0, 12).map(x => `${x.h.nm} ${x.min.toFixed(0)} min, ${x.lifts} lift, ${x.h.svc}`)); assert(r.length > 8 && r[0].min < 15); });
const H = nm => { const h = net.huts.find(x => x.nm === nm); assert(h, nm); return h; };
test('hutten: wat we weten heeft een bron, en Lisa Alm en Almstadl staan op hun plek', () => {
  for (const h of net.huts) { if (['svc', 'eten', 'ff', 'partner', 'prijs', 'open'].some(k => h[k])) assert(h.src?.length, h.nm + ' zonder bron'); if (h.prijs) assert(/^20\d\d/.test(h.kaart), h.nm + ' zonder datum van de menukaart'); if (h.svc) assert(['tafel', 'zelf', 'beide'].includes(h.svc), h.nm); if (h.open) assert(!h.dicht || /dicht|behalve/.test(h.open), h.nm); }
  for (const [nm, m, no] of [['Almstadl', 1666, '17'], ['Lisa Alm', 1520, '6'], ['Auhofalm', null, '17'], ['Strassalm', 1530, '31']]) { const h = H(nm); assert.equal(net.trails[h.t[0]].no, no, nm); assert(m == null || Math.abs(h.m - m) <= 20, `${nm} ${h.m} m`); }
  const c = ctx(openAll, 720), near = (lift, nm) => C.lunch(net, net.lifts[L(lift)].s.at(-1), c).find(x => x.h.nm === nm)?.min; log('Almstadl', near('Flying Mozart 2', 'Almstadl'), 'Lisa Alm', near('Spacejet 2', 'Lisa Alm')); assert(near('Flying Mozart 2', 'Almstadl') < 12 && near('Spacejet 2', 'Lisa Alm') < 12);
  assert(!net.huts.some(h => /Oberga/.test(h.nm)), 'Obergassalm is alleen in de zomer open');
});
test('naar een hut: elke stap sluit aan, en de laatste piste telt tot aan de hut', () => {
  const c = ctx(openAll, 660); let n = 0, geknipt = 0;
  for (const nm of ['Buchaubahn', 'Achterjet', 'Champion Shuttle']) { const van = net.lifts[L(nm)].s.at(-1); net.huts.forEach((h, i) => {
    const x = C.naarHut(net, van, c, i); if (!x) return; n++; let bij = van; for (const e of x.p) { const a = e.a ?? net.trails[e.i].a; assert.equal(a, bij, h.nm); bij = e.b ?? net.trails[e.i].b; }
    const r = C.lunch(net, van, c, { max: 600 }).find(q => q.i === i); assert(Math.abs(r.min - x.min) < 1e-9); assert(x.st.every(s => s.t !== 'p' || s.len > 0), h.nm);
    if (x.tot) { const t = net.trails[x.tot.i], p = t.g[x.tot.j]; geknipt += x.tot.len < t.len - 50; assert(x.tot.len <= t.len + 5); assert(t.g.every(q => C.dist(q, [h.lat, h.lon]) >= C.dist(p, [h.lat, h.lon]) - 1e-6), h.nm); }
  }); }
  log(`${n} routes, ${geknipt} houden halverwege een piste op`); assert(n > 120 && geknipt > 20);
  assert.equal(C.naarHut(net, net.lifts[L('Buchaubahn')].s.at(-1), ctx({ trail: openAll.trail, lift: net.lifts.map(l => l.nm === 'G-Link' ? 'closed' : 'open') }, 660), net.huts.indexOf(H('Wagrainerhaus'))), null, 'zonder G-Link geen verzonnen weg');
});
test('nog in het dal: elke route naar een hut begint met een lift', () => {
  const c = ctx(openAll, 600), nmn = b => C.dalLiften(net, b).map(i => net.lifts[i].nm), vind = (la, lo) => { const d = C.bijDal(net, [la, lo]); return d && [d.nm, ...d.l.map(i => net.lifts[i].nm)]; }; let n = 0;
  assert.deepEqual(nmn('Alpendorf').sort(), ['Gernkogelbahn', 'Gondel Alpendorf']); assert.deepEqual(nmn('Flachau').sort(), ['Achterjet', 'Spacejet 1', 'Starjet 1']); assert.deepEqual(nmn('Kleinarl'), ['Champion Shuttle']);
  for (const b of Object.keys(net.base)) { const van = C.dalLiften(net, b).map(i => net.lifts[i].s[0]); net.huts.forEach((h, i) => { if (h.bar) return; const x = C.naarHut(net, van, c, i); if (!x) return; if (x.p.length && x.min > 3) { n++; assert.equal(x.p.find(e => e.t !== 'w').t, 'l', `${b} ${h.nm}`); assert(C.dalLiften(net, b).includes(x.p.find(e => e.t === 'l').i)); } }); }
  log(`${n} routes vanuit een dal`); assert(n > 250);      // de rest ligt beneden naast de lift
  assert.deepEqual(vind(47.3222, 13.1905).slice(0, 2), ['Alpendorf', 'Gondel Alpendorf'], 'een paar honderd meter van de gondel'); assert.equal(vind(47.3275, 13.2385)[1], 'Buchaubahn'); assert.equal(vind(...net.lifts[L('Flying Mozart 2')].g.at(-1).slice(0, 2)), null, 'boven op de berg is niet het dal');
  const v = L('Buchaubahn'), e = net.out[net.lifts[v].s[0]].find(e => e.t === 'l' && e.i === v), i = net.huts.indexOf(H('Wagrainerhaus')), x = C.naarHut(net, net.lifts[v].s.at(-1), c, i, [e]), y = C.naarHut(net, net.lifts[v].s.at(-1), c, i);
  assert.equal(x.st[0].nm, 'Buchaubahn', 'de lift die je koos is de eerste stap'); assert.equal(x.st.length, y.st.length + 1); assert.equal(x.min, y.min);
});
test('hutten zoeken: op naam, plaats en gerecht, zonder accenten, en geen bars', () => {
  const over = h => [h.svc, h.eten], z = q => C.zoekHutten(net, q, over).map(i => net.huts[i].nm); assert.equal(z('').length, net.huts.filter(h => !h.bar).length); assert(z('KUHBERG').some(n => n.startsWith('Kühberg'))); assert(z('grossunterberg').length === 1); assert(z('pizza eigen').includes('Buchauhütte')); assert.deepEqual(z('sushi'), []); assert.deepEqual(z('fliegenpilz'), []);
});
test('hutten: rustdagen', () => {
  const d = (nm, day) => C.hutClosed(H(nm), day);
  assert.equal(d('Grafenbergalm', '2026-12-31'), 'hut'); assert.equal(d('Grafenbergalm', '2026-12-27'), ''); assert.equal(d('Sonnalm', '2026-12-28'), ''); assert.equal(d('Sonnalm', '2027-01-11'), 'hut'); assert.equal(d('Sonnalm', '2027-01-04'), '');
  assert.equal(d('Latschenhof', '2026-12-28'), 'osm'); assert.equal(d('Latschenhof', '2026-12-27'), ''); assert.equal(d('PuraAlm', '2026-12-28'), ''); assert.equal(C.hutClosed({ oh: 'Mo-Su,PH 08:00-18:00' }, '2026-12-27'), ''); assert.equal(C.hutClosed({ oh: '09:30-24:00' }, '2026-12-27'), '');
});
test('geschiedenis: op hoeveel dagen stond een lift dicht', () => {
  const h = C.closedDays([J('./liftgeschiedenis.json')], '2026-12-25T15:00'), of = nm => h[net.lifts[L(nm)].k]; log(Object.entries(h).filter(([, v]) => v[0]));
  assert.deepEqual(['Hirschkogelbahn', 'Sonntagskogelbahn 3', 'Strassalmbahn', 'G-Link', 'Achterjet', 'Kogelalmbahn', 'Topliner'].map(of), [[2, 21], [2, 21], [1, 21], [1, 21], [0, 21], [0, 20], [2, 10]]);
  assert.deepEqual(C.closedDays([J('./liftgeschiedenis.json')], '2026-12-25T08:30')[net.lifts[L('Strassalmbahn')].k], [0, 20], 'om 08:30 is er vandaag nog niet gekeken');
  assert.deepEqual(C.closedDays([J('./liftgeschiedenis.json')], '2026-12-29T11:00', '2026-12-25T13:41:54.283094+01:00'), h, 'dagen waarop LiftRadar niet keek tellen niet mee');
  assert.equal(of('Stegbachlift'), undefined, 'nog nooit open: niets over te zeggen');
});
test('GPX: gemeten wachttijden kloppen met de echte, bij elk soort spoor', () => {
  const edge = (d, j) => [-3, -2, -1, 1, 2, 3].some(k => d[j + k] && d[j + k].doing !== d[j].doing), from = ['Gondel Alpendorf', 'Buchaubahn', 'Rote 8er 1', 'Achterjet', 'Champion Shuttle'];
  const how = { 'elke seconde': () => true, 'elke 10 seconden': (x, j) => j % 10 === 0, 'autopauze': (x, j, d) => x.doing !== 'wacht' || edge(d, j), 'veel ruis': () => true };
  for (const [nm, keep] of Object.entries(how)) { let n = 0, worst = 0; for (const [s, first] of from.entries()) {
    const day = skiDay(net, s + 1, { first, noise: nm === 'veel ruis' ? 10 : 4 }), r = G.waits(net, G.readGpx(toGpx(day.pts.filter(keep)))); n += day.truth.length;
    assert.deepEqual(r.waits.map(w => w.l), day.truth.map(w => w.l), nm); assert.equal(r.rides, day.truth.length); r.waits.forEach((w, j) => { worst = Math.max(worst, Math.abs(w.m - day.truth[j].m)); });
  } log(nm, n, 'ritten, grootste verschil', worst.toFixed(1), 'min'); assert(n > 20 && worst <= .5, `${nm}: ${worst}`); }
});
test('GPX: wat niet te zien is, telt niet mee', () => {
  const l = nm => net.lifts[L(nm)], up = nm => [l(nm).g, l(nm).min * 60, 'lift'], stay = (p, s) => [[p], s, 'wacht'], come = p => [[[p[0] + .004, p[1]], p], 60, 'ski'], m = (...parts) => G.waits(net, trace(parts)), A = l('Achterjet').g[0], F = l('Flying Mozart 1'), top = stay(l('Achterjet').g.at(-1), 60);
  assert.deepEqual(m(come(A), stay(A, 300), up('Achterjet'), top).waits.map(w => [w.l, Math.round(w.m)]), [['Achterjet', 5]]);
  assert.deepEqual(m(come(A), stay(A, 1500), up('Achterjet'), top), { rides: 1, waits: [] }, 'langer dan 20 minuten is een pauze');
  assert.deepEqual(m(stay(A, 300), up('Achterjet'), top), { rides: 1, waits: [] }, 'spoor begint pas in de rij');
  assert.deepEqual(m(come(A), stay(A, 300), come(A), stay([47.1, 13.6], 60)), { rides: 0, waits: [] }, 'wel gestaan, niet omhoog gegaan');
  const day = skiDay(net, 1), gap = day.pts.filter(q => !day.truth.some(w => Math.abs(q.t - w.t) < 6e4)); assert.deepEqual(G.waits(net, gap).waits, [], 'geen gps rond de aankomst');
  assert.deepEqual(m(come(F.g[0]), stay(F.g[0], 240), up('Flying Mozart 1'), stay(F.g.at(-1), 40), up('Flying Mozart 2'), stay(l('Flying Mozart 2').g.at(-1), 60)).waits.map(w => w.l), ['Flying Mozart 1'], 'blijven zitten in het middenstation');
  const G1 = [...l('G-Link').g].reverse(); assert.deepEqual(m(come(G1[0]), stay(G1[0], 180), [G1, l('G-Link').min * 60, 'lift'], stay(G1.at(-1), 60)).waits.map(w => [w.l, Math.round(w.m)]), [['G-Link', 3]], 'de G-Link ook andersom');
  assert.deepEqual(G.readGpx('<gpx><trkpt lat="47.3" lon="13.2"><ele>900</ele></trkpt></gpx>'), []); assert.deepEqual(G.waits(net, []), { rides: 0, waits: [] }); assert.deepEqual(G.middle([9, 1, 4]), { n: 3, mid: 4, lo: 1, hi: 9 });
  assert.equal(G.readGpx("<x:trkpt lon='13.2' lat='47.3'><x:time>2026-12-27T09:00:00+01:00</x:time></x:trkpt>")[0].t, Date.parse('2026-12-27T08:00:00Z'), 'andere schrijfwijze');
});
// ---------- waar is het goed? ----------
const GG = B.maakGebieden(net), WAG = 2, FLA = 3, SHU = 4, gb = i => B.gebiedVan(net, net.trails[i]), top = nm => net.lifts[L(nm)].s.at(-1);
const weer = (o = {}) => () => ({ T: -3, P: 0, cloud: .1, wind: 20, wind8: 15, van: 315, fresh: 0, rain: 0, melt: 0, ...o });
// op de kant van Flachau is de zon om 14:00 weg, op de kant van Wagrain blijft hij tot 16:00
const middagzon = (i, t) => gb(i) === FLA ? (t < 840 ? .9 : .05) : gb(i) === WAG ? .9 : .1;
const gc = (t, x = {}, thuis = net.base.Flachau) => { const c = { st: openAll, allow: all, t, done: new Set(), sun: middagzon, weather: () => null, weer: weer(), wolk: () => () => .1, mist: () => false, bos: net.trails.map(() => .5), luw: () => .5, ...x }; c.neck = C.bottlenecks(net, c); c.late = C.latest(net, thuis, c); return c; };
const waar = (nm, t, x, thuis, f = new Set()) => { const c = gc(t, x, thuis); return { c, ...B.waarheen(net, GG, [top(nm)], t, c, f) }; };
test('gebieden: elke piste hoort bij één gebied en elk gebied heeft pistes en liften', () => {
  assert.equal(GG.reduce((a, g) => a + g.p.length, 0), net.trails.length); for (const g of GG) assert(g.p.length > 10 && g.liften.length > 2, g.nm);
  for (const [nm, g] of [['Gernkogelbahn', 0], ['Grafenbergbahn 2', 1], ['Flying Mozart 2', 2], ['Starjet 1', 3], ['Powder Shuttle', 4]]) assert(GG[g].liften.includes(L(nm)), nm);
});
test('gebieden: het telt hoe het is als je er aankomt', () => {
  const a = waar('Achterjet', 14 * 60 - 5); assert.equal(a.goed[0].G.g, WAG, 'zon gaat weg aan de kant van Flachau: naar de kant van Wagrain'); assert(a.goed[0].t0 >= 14 * 60 - 5 + a.goed[0].r.min - .01);
  const k = waar('Achterjet', 14 * 60 + 15, { sun: i => ({ [FLA]: .2, [WAG]: .6 })[gb(i)] ?? .3 }); assert.equal(k.goed[0].G.g, WAG, '20% zon hier en 60% op 7 minuten: ga daarheen');
  const b = waar('Achterjet', 11 * 60); assert(b.goed[0].hier && b.goed[0].G.g === FLA && b.blijf, 'elders niet duidelijk beter: blijf'); assert.equal(b.goed[0].zonT.tot, 840);
  const c = waar('Achterjet', 13 * 60), s = B.straks(net, GG, [top('Achterjet')], 13 * 60, c.c, new Set(), c.goed[0]); if (c.goed[0].G.g === FLA) assert(s && s.o.G.g === WAG && s.t >= 13.5 * 60 && s.t <= 14 * 60, 'zegt van tevoren wanneer het elders beter wordt'); log('13:00', c.goed.map(o => [o.G.nm, o.waarde.toFixed(2), o.hier]), s?.t);
});
test('gebieden: "vooral zon" zegt hetzelfde als de staafjes', () => {
  const G = GG[FLA], z = (geo, wolk) => B.zonTot(net, G, 660, gc(660, { sun: () => geo, wolk: wolk == null ? null : () => () => wolk }));
  assert(z(.55, .55).nooit, 'half in de schaduw en half bewolkt: dat is geen vooral zon'); assert(z(.95, .1).nu && z(.55, .1).nu && z(.95, .5).nu); assert(z(.95, .7).nooit, 'zwaar bewolkt'); assert(z(.55, null).nu, 'wolken onbekend: dan telt alleen de schaduw, en dat staat erbij');
});
test('gebieden: wind, sneeuwval en bos maken verschil', () => {
  const vlak = { sun: () => .5 }, wind = { ...vlak, weer: weer({ T: -12, wind: 70, wind8: 60 }), luw: i => gb(i) === FLA ? 1 : 0 };
  const w = waar('Achterjet', 660, wind), f = w.goed.find(o => o.G.g === FLA), g = w.goed.find(o => o.G.g === WAG); assert(f.voelt > g.voelt + 2, 'uit de wind voelt warmer'); assert(f.cijfer > g.cijfer);
  const s = waar('Flying Mozart 2', 660, { ...vlak, weer: weer({ P: 1.5, cloud: 1 }), wolk: () => () => 1, bos: net.trails.map((_, i) => gb(i) === WAG ? .9 : .1) }), x = s.goed.find(o => o.G.g === WAG), y = s.goed.find(o => o.G.g === FLA); assert(x.zicht > y.zicht + .3, 'langs bos zie je meer in sneeuwval');
  const m = waar('Flying Mozart 2', 660, { ...vlak, mist: () => true }); assert(m.goed.every(o => o.zicht <= .11), 'in mist helpt bos niet');
  const tot = { ...vlak, mist: t => t <= 720 ? true : null }, h = waar('Achterjet', 660, tot); assert.equal(B.straks(net, GG, [top('Achterjet')], 660, h.c, new Set(), h.goed.find(o => o.hier)), null, 'een webcambeeld dat vervalt maakt een andere kant niet beter');
  assert.equal(B.streek(315), 'noordwesten'); assert.equal(B.streek(359), 'noorden'); assert(Math.abs(B.voelt(-10, 30) + 19.5) < .5); assert.equal(B.voelt(-10, null), null);
});
test('gebieden: wat niet bekend is blijft null en verandert de volgorde niet', () => {
  const o = waar('Achterjet', 660, { weer: () => null, wolk: null, mist: () => null, bos: null, luw: null }).goed[0]; for (const k of ['wolk', 'wind', 'stoot', 'voelt', 'zicht', 'mist', 'luw', 'bos', 'sneeuw']) assert.equal(o[k], null, k); assert(o.cijfer > 0 && Number.isFinite(o.cijfer));
  const niets = { weer: () => null, mist: () => null, bos: null, luw: null, sun: i => gb(i) === SHU ? .95 : .45 }, verschil = x => { const c = gc(640, x, net.base.Alpendorf), g = B.waarheen(net, GG, net.base.Alpendorf, 640, c, new Set()).goed, w = n => g.find(o => o.G.g === n).waarde; return w(SHU) - w(0); };
  assert(Math.abs(verschil(niets) - verschil({ ...niets, weer: weer(), mist: () => false })) < .06, 'zonder weerbericht weegt zon niet ineens zwaarder dan de reistijd'); assert(verschil(niets) < 0, 'dus geen 75 minuten reizen voor zon waarvan je niet weet of hij doorkomt');
  const z = waar('Achterjet', 660, { sun: () => null }).goed[0]; assert.equal(z.zon, null); assert.equal(z.zonT, null);
});
test('gebieden: niets voorstellen dat dicht is of waar je niet meer van terugkomt', () => {
  const dicht = { lift: openAll.lift, trail: net.trails.map((_, i) => gb(i) === WAG ? 'closed' : 'open') }; assert(waar('Achterjet', 660, { st: dicht }).af.some(x => x.G.g === WAG && x.waarom === 'dicht'));
  const geenLink = { trail: openAll.trail, lift: net.lifts.map(l => l.nm === 'G-Link' ? 'closed' : 'open') }; assert(waar('Gernkogelbahn', 660, { st: geenLink }).af.some(x => x.G.g === SHU && x.waarom === 'weg'), 'zonder G-Link kom je niet op de Shuttleberg');
  for (const t of [780, 840, 870, 900, 930]) for (const nm of ['Achterjet', 'Flying Mozart 2', 'Hirschkogelbahn']) for (const thuis of [net.base.Alpendorf, net.base.Flachau]) { const r = waar(nm, t, {}, thuis); for (const o of r.goed) if (!o.hier) assert(r.c.late[o.r.n] >= o.t0 + 30, `${nm} ${t} ${o.G.nm}`); }
});
test('de dag in het kort: reistijd telt mee, en verkassen alleen als het duidelijk beter is', () => {
  const kort = (dorp, delen, x) => { const c = gc(600, x, net.base[dorp]); return { c, D: B.dag(net, GG, net.base[dorp], delen, c, new Set()) }; }, N = [['Nu', 660]], hele = [['Ochtend', 600, 510], ['Middag', 840, 600]], gelijk = { sun: () => .6 };
  for (const [dorp, g] of [['Alpendorf', 0], ['Flachau', FLA], ['Wagrain', WAG]]) { const { D } = kort(dorp, N, gelijk), o = D[0].o; assert([g, WAG === g ? 1 : g].includes(o.G.g), `overal even goed vanuit ${dorp}: dichtbij, niet ${o.G.nm}`); assert(o.r.min < 15 && D[0].vanaf === null); }
  const ver = kort('Alpendorf', N, { sun: i => gb(i) === SHU ? .7 : .6 }).D[0]; assert.notEqual(ver.o.G.g, SHU, 'een beetje meer zon is een uur reizen niet waard');
  const blijf = kort('Flachau', hele, gelijk).D; assert.equal(blijf.length, 2); assert.equal(blijf[1].o.G, blijf[0].o.G); assert.equal(blijf[1].vanaf, blijf[0].o.G); assert.equal(blijf[1].ook, null, 'blijven is één advies');
  const zon = kort('Flachau', hele, { sun: (i, t) => gb(i) === FLA ? (t < 780 ? .9 : .05) : gb(i) === WAG ? (t < 780 ? .3 : .9) : .1 }).D; assert.deepEqual(zon.map(x => x.o.G.g), [FLA, WAG], "'s middags de zon achterna"); assert(zon[1].o.r.min > 0 && zon[1].o.r.min < 30, 'met de reistijd vanaf het gebied van de ochtend');
  const { c, D } = kort('Alpendorf', [['Nu', 900]], {}); for (const x of D) assert(c.late[x.o.r.n] >= x.o.t0 + 30, 'nooit ergens heen waar je niet meer van terugkomt');
});
// ---------- sneeuw en zicht ----------
const top3 = Z.toppen(net, GG), dag0 = Date.parse('2026-12-28T00:00:00+01:00'), ms = m => dag0 + m * 6e4;
// Nagemaakt antwoord van GeoSphere: f(top, i) geeft per tijdstip de waarden. stap in minuten, het eerste tijdstip op `van`
const geo = (stap, van, n, f, run = van) => ({ reference_time: new Date(ms(run)).toISOString(), timestamps: Array.from({ length: n }, (_, i) => new Date(ms(van + i * stap)).toISOString()), features: top3.map(p => { const R = Array.from({ length: n }, (_, i) => f(p, van + i * stap)); return { properties: { parameters: Object.fromEntries(Object.keys(R[0]).map(k => [k, { data: R.map(x => x[k]) }])) } }; }) });
const uurB = (f, van = 420, n = 24) => Z.lees('uur', geo(60, van, n, (p, t) => ({ tp: 0, rain: 0, snowlmt: 600, '2r': 60, ...f(p, t) })), top3.length), kortB = (f, van = 420) => Z.lees('kort', geo(15, van, 13, (p, t) => ({ rr: 0, rh2m: 60, ...f(p, t) })), top3.length);
const lucht = (u, k = null) => { const l = Z.maakLucht(u, k, top3); return (g, m) => l(g, ms(m)); };
test('zicht: elk gebied heeft een tot drie toppen, hoog genoeg en in een eigen vakje', () => {
  for (const g of GG) { const T = top3.filter(p => p.g === g.g); assert(T.length >= 1 && T.length <= 3 && T.every(p => p.m >= 1500), g.nm); }
  const u = Z.adres('uur', top3); assert.equal(u.split('lat_lon=').length - 1, top3.length); assert(u.includes('nwp-v2-1h-1km?parameters=tp,rain,snowlmt,2r&lat_lon=47.')); assert(Z.adres('kort', top3).includes('nowcast-v1-15min-1km')); assert.throws(() => Z.lees('uur', { features: [], timestamps: [] }, 3));
});
test('sneeuw: hoe laat, waar, hoeveel, en wat er als regen valt', () => {
  // tp op 11:00 is wat er tussen 10:00 en 11:00 viel
  const l = lucht(uurB((p, t) => p.g === WAG && [660, 720, 840].includes(t) ? { tp: 1.5 } : p.g === FLA && t === 660 ? { tp: 1, rain: .75 } : p.g === 0 ? { tp: .1 } : {}));
  const b = Z.buien(l, WAG, 540, 960); assert.deepEqual(b.map(x => [x.van, x.tot]), [[600, 720], [780, 840]], 'een uur droog ertussen: twee buien'); assert(Math.abs(b[0].sneeuw - 3) < .01 && b[0].regen === 0);
  const n = Z.buien(l, FLA, 540, 960); assert.equal(n.length, 1); assert(Math.abs(n[0].regen - .75) < .01 && Math.abs(n[0].sneeuw - .25) < .01, 'regen en sneeuw apart'); assert.deepEqual(Z.buien(l, 0, 540, 960), [], 'een paar vlokken is geen bui'); assert(Math.abs(Z.piek(l, 0, 540, 960) - .1) < .001, 'maar ook niet niets');
  assert.deepEqual(Z.buien(l, WAG, 630, 960)[0].van, 630, 'begint bij nu'); assert.equal(Z.buien(lucht(null), WAG, 540, 960), null, 'geen bericht is niet hetzelfde als droog'); assert.equal(Z.buien(l, WAG, 3000, 3400), null, 'verder dan het bericht reikt');
});
test('sneeuw: de komende drie uur gaat de verwachting per kwartier voor', () => {
  const u = uurB((p, t) => t === 660 ? { tp: 1 } : {}), l = lucht(u, kortB((p, t) => t === 630 || t === 645 ? { rr: .5 } : {}, 600)), b = Z.buien(l, WAG, 600, 960); assert.deepEqual(b.map(x => [x.van, x.tot]), [[615, 645]], 'op het kwartier'); assert(Math.abs(b[0].sneeuw - 1) < .01);
  assert.equal(lucht(u, kortB(() => ({ rr: null }), 600))(WAG, 630).val, 1, 'ontbreekt een kwartier, dan het uur');
});
test('zicht: in de wolken bij hoge luchtvochtigheid op de top, en onbekend blijft onbekend', () => {
  const l = lucht(uurB((p, t) => ({ '2r': p.g === WAG ? 96 : p.g === FLA ? 85 : p.g === 0 ? null : 70 }))), n = g => l(g, 660).nevel; assert.equal(n(WAG), 1); assert.equal(n(FLA), .5); assert.equal(n(SHU), 0); assert.equal(n(0), null);
  const z = x => B.zichtVan({ mist: null, nevel: null, neer: 0, wolk: .1, bos: .5, ...x }), k = x => z(x) && [z(x).k, z(x).door]; assert.equal(z({}), null, 'geen webcam en geen verwachting: niets zeggen');
  assert.deepEqual(k({ nevel: 0 }), ['goed', '']); assert.deepEqual(k({ nevel: 1 }), ['slecht', 'nevel']); assert.deepEqual(k({ nevel: 1, mist: false }), ['goed', ''], 'de webcam gaat voor'); assert.deepEqual(k({ nevel: 0, mist: true }), ['slecht', 'mist']);
  assert.deepEqual(k({ nevel: 0, neer: 2, bos: 0 }), ['slecht', 'sneeuw']); assert.deepEqual(k({ nevel: 0, neer: 1, bos: .9 }), ['matig', 'sneeuw'], 'bos geeft houvast'); assert.deepEqual(k({ nevel: 0, wolk: 1, bos: .1 }), ['matig', 'vlak'], 'vlak licht'); assert.deepEqual(k({ neer: 2, bos: 0 }), ['slecht', 'sneeuw']);
});
test('zicht: wat eerder over vanochtend gezegd is blijft staan, tot het bericht van een ander aantal toppen is', () => {
  const oud = uurB(() => ({ tp: 1 }), 420, 10), nieuw = uurB(() => ({ tp: 2 }), 660, 10), p = Z.plak(oud, nieuw, ms(480)); assert.equal(p.T[0], ms(480)); assert.equal(p.T.length, 13); assert.deepEqual([p.tp[0][2], p.tp[0][3]], [1, 2]); assert.equal(p.run, nieuw.run);
  assert.equal(Z.plak(null, nieuw, 0), nieuw); assert.equal(Z.plak({ ...oud, tp: oud.tp.slice(1) }, nieuw, 0), nieuw); assert.equal(lucht(p)(WAG, 500).val, 1);
});
test('gebieden: in de wolken geen zon beloven, en dan liever de kant die vrij is', () => {
  const l = lucht(uurB(p => p.g === WAG ? { '2r': 98 } : {})), x = { sun: () => .7, mist: () => null, lucht: l }, w = waar('Flying Mozart 2', 660, x), o = g => w.goed.find(q => q.G.g === g); assert(o(WAG).zon < .2 && o(FLA).zon > .5); assert(o(WAG).zonT.nooit && o(FLA).zonT.nu); assert(o(WAG).zicht < .2 && o(FLA).zicht > .9); assert.notEqual(w.goed[0].G.g, WAG);
  const zelf = waar('Flying Mozart 2', 660, { ...x, mist: () => false }).goed.find(q => q.G.g === WAG); assert(zelf.zon > .5 && zelf.zicht > .9 && zelf.zonT.nu, 'ziet de webcam dat het vrij is, dan geldt dat');
  assert.equal(B.toestand(net, GG[FLA], 660, gc(660, { lucht: lucht(uurB(() => ({ tp: 1, rain: 1 }))) })).nat, true, 'regen op de berg, ook als het weerbericht vorst zegt');
});
test('tweede weerbericht: zelfde vorm, zelfde uur, en onbekend blijft onbekend', () => {
  const uur = (h, T, mm) => ({ time: `2026-12-26T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { air_temperature: T, cloud_area_fraction: h * 5, wind_speed: 3 } }, ...(mm == null ? {} : { next_1_hours: { details: { precipitation_amount: mm } } }) } });
  const w = C.metWeer([{ properties: { timeseries: [uur(9, -1, .5), uur(10, -2, 1), uur(11, -3, 0), uur(12, -4)] } }, { properties: { timeseries: [uur(10, -5, 2), uur(11, -6, 0)] } }]);
  assert.deepEqual(w[0], { time: ['2026-12-26T11:00', '2026-12-26T12:00'], T: [-2, -3], P: [null, 1], c: [50, 55], g: [null, null], h: [null, null], d: [null, null] }, 'plaatselijke tijd, en neerslag bij het uur dat voorbij is'); assert.deepEqual(w[1].time, w[0].time);
  assert.equal(C.metWeer([{ properties: { timeseries: [{ ...uur(9, 1, 0), time: '2027-07-01T09:00:00Z' }] } }])[0].time[0], '2027-07-01T11:00', 'zomertijd'); assert.throws(() => C.metWeer([{ properties: { timeseries: [] } }]));
});

// Nagemaakte wolkenladder: f(hoogte in m) geeft de luchtvochtigheid
const trap = f => Z.LADDER.map(p => f(p.m)), hier = [47.33, 13.35], vlakbij = (a, b, d, nm) => assert(a != null && Math.abs(a - b) <= d, `${nm}: ${a}, verwacht ${b}`);
test('wolken: hoe hoog ze hangen, mist in het dal, en onbekend blijft onbekend', () => {
  const dek = Z.wolken(Z.profiel(trap(m => m < 1600 ? 70 : 97), ...hier)); vlakbij(dek.basis, 1600, 150, 'onderkant'); assert.equal(dek.dal, null); assert(dek.nat[0] < .1 && dek.nat.at(-1) > .9);
  const mist = Z.wolken(Z.profiel(trap(m => m < 1000 ? 98 : 40), ...hier)); vlakbij(mist.dal, 1000, 200, 'mist in het dal'); assert.equal(mist.basis, null, 'boven de mist is het vrij');
  assert.equal(Z.wolken(Z.profiel(trap(() => 60), ...hier)).basis, null, 'droge lucht: geen wolken'); assert.equal(Z.wolken(Z.profiel(trap(() => null), ...hier)), null, 'geen bericht is niet hetzelfde als geen wolken');
  assert.equal(new Set(Z.LADDER.map(p => p.la + ',' + p.lo)).size, 30); assert.equal(Z.adres('uurHoog', Z.LADDER, '2026-12-27T17:00').split('lat_lon=').length, 31); assert(Z.adres('kortHoog', Z.LADDER).includes('parameters=rh2m&'));
});
test('wolken: het beeld klopt met wat de webcam en de toppen zeggen', () => {
  const droog = trap(() => 60), nat = trap(m => m < 1400 ? 70 : 98), cam = v => [{ la: 47.3257, lo: 13.3472, m: 1850, in: v, cam: true }], daar = [47.3257, 13.3472], bij = (W, m) => W.nat[Z.LAGEN.indexOf(m)];
  const a = Z.maakWolken(droog, cam(true))(...daar); assert(bij(a, 1900) > .7, 'de webcam zit in de mist, dus daar hangt een wolk'); const b = Z.maakWolken(nat, cam(false))(...daar); assert(bij(b, 1800) < .3, 'de webcam is vrij, dus daar geen wolk'); assert(bij(Z.maakWolken(nat)(...daar), 1800) > .9);
  assert(bij(Z.maakWolken(null, cam(true))(...daar), 1900) > .7, 'ook zonder verwachting'); assert.equal(Z.maakWolken(null)(...daar), null); assert(bij(Z.maakWolken(nat, [], () => .05)(...daar), 1800) < .1, 'heldere lucht volgens het weerbericht: geen dek');
});
// ---------- hoe ligt de sneeuw ----------
// Nagemaakt weer voor de sneeuw: f(uur vanaf middernacht van dag -3, plek) => { t, d, p, z }. Daarna komt de verwachting, zelfde vorm
const snP = Sn.plekken(net, GG), snST = Sn.stukken(net, B.gebiedVan), snT = Array.from({ length: 96 }, (_, h) => dag0 - 72 * 36e5 + h * 36e5), snNu = 72 + 9;
const snRij = f => { const W = snP.map(p => snT.map((_, h) => ({ t: -5, d: -8, p: 0, z: 0, ...f(h, p) }))), k = q => W.map(r => r.map(x => x[q])), was = { T: snT.slice(0, snNu + 1), t: k('t'), d: k('d'), p: k('p'), z: k('z') }, w = { T: snT.slice(snNu - 3), t: W.map(r => r.slice(snNu - 3).map(x => x.t)), rv: W.map(r => r.slice(snNu - 3).map(x => 100 * Math.exp(17.62 * x.d / (243.12 + x.d) - 17.62 * x.t / (243.12 + x.t)))), p: W.map(r => r.slice(snNu - 3).map(x => x.p)), nat: W.map(r => r.slice(snNu - 3).map(x => x.t > 1 ? x.p : 0)), z: W.map(r => r.slice(snNu - 3).map(x => x.z)) }; return Sn.reeks(was, w, snP); };
const snF = (f, tik) => Sn.maakSneeuw(snRij(f), snP, snST, dag0, () => 0, tik), snIn = (F, g, t, ok = () => true) => Sn.samen(GG[g].p.flatMap(i => F(i, t)).filter(ok));
test('sneeuw: koud, dooi, vorst, regen en verse sneeuw geven elk hun eigen ondergrond', () => {
  assert.equal(snIn(snF(() => ({})), FLA, 600).k, 'strak', 'dagen koud en droog');
  assert.equal(snIn(snF(h => h > 60 ? { t: 4, d: 2 } : {}), FLA, 600).k, 'nat', 'een halve dag dooi');
  const vorst = snF(h => h > 54 && h < 74 ? { t: 4, d: 2 } : {}); assert.equal(snIn(vorst, FLA, 540).k, 'ijs', 'dooi en dan vorst');
  assert.equal(snIn(snF(h => h === 70 ? { t: 3, d: 3, p: 6 } : { t: -4, d: -5 }), FLA, 540).k, 'ijs', 'regen op koude sneeuw');
  const vers = snIn(snF(h => h > 72 && h < 79 ? { d: -5, p: 2 } : {}), FLA, 540); assert.equal(vers.k, 'vers'); assert(vers.vers > 10 && vers.vers < 14, 'ongeveer 12 cm');
  assert.equal(snIn(snF(h => h > 54 && h < 74 ? { t: 4, d: 2 } : h > 74 && h < 80 ? { p: 2, d: -5 } : {}), FLA, 540).k, 'vers', 'verse sneeuw dekt het ijs af');
  assert.equal(snIn(snF(h => h > 40 && h < 58 ? { p: 2, d: -5 } : {}), FLA, 540).k, 'strak', "'s avonds gewalst: niet meer los");
});
test('sneeuw: onderin anders dan boven, en later op de dag anders dan nu', () => {
  const X = snIn(snF((h, p) => h > 60 && p.m < 1500 ? { t: 3, d: 1 } : {}), FLA, 600); assert.equal(X.boven, 'strak'); assert.equal(X.onder, 'nat'); assert(X.grens >= 1000 && X.grens <= 1700, `grens ${X.grens}`);
  const D = snF(h => h > 83 ? { t: 5, d: 3 } : {}), c = { ...gc(600), sneeuw: D }, o = B.omslag(net, GG[FLA], 600, c); assert(o.om && ['zacht', 'nat'].includes(o.om.k) && o.om.t >= 690 && o.om.t <= 840, JSON.stringify(o)); assert.equal(B.omslag(net, GG[FLA], 600, { ...c, sneeuw: snF(() => ({})) }).om, null, 'blijft het gelijk, dan geen omslag');
  const steil = x => snST.flat().some(s => s.ele === x.ele && s.hel > .25), nat = snF(h => h > 60 ? { t: 4, d: 2 } : {}), b = t => snIn(nat, FLA, t, steil).bult; assert(b(540) === 0 && b(900) > .5, `bulten groeien overdag: ${b(540)} en ${b(900)}`); assert(snIn(snF(() => ({})), FLA, 900).bult < .05, 'koude harde sneeuw geeft geen bulten');
});
test('sneeuw: wat jij doorgeeft gaat voor, daar en een paar uur', () => {
  const tik = [{ g: FLA, laag: 1000, hoog: 1500, van: 600, tot: 780, k: 'ijs', bult: null }], F = snF(() => ({}), tik), bij = (g, t, a, b) => snIn(F, g, t, x => x.ele >= a && x.ele <= b); assert.equal(bij(FLA, 660, 1000, 1500).k, 'ijs'); assert.equal(bij(FLA, 660, 1000, 1500).jij, 600);
  assert.equal(bij(FLA, 800, 1000, 1500).k, 'strak', 'na drie uur telt de schatting weer'); assert.equal(bij(FLA, 660, 1550, 2000).k, 'strak', 'hoger niet'); assert.equal(bij(WAG, 660, 1000, 1500).k, 'strak', 'andere kant niet');
});
test('sneeuw: onbekend blijft onbekend', () => {
  assert.equal(Sn.reeks(null, null, snP), null); const D = snRij(() => ({})); assert.equal(Sn.reeks({ T: snT.slice(0, 30), t: snP.map(() => Array(30).fill(-3)), d: snP.map(() => Array(30).fill(-4)), p: snP.map(() => Array(30).fill(0)), z: snP.map(() => Array(30).fill(0)) }, { T: snT.slice(60), t: [], rv: [], p: [], nat: [], z: [] }, snP), null, 'een gat van een dag vullen we niet');
  assert.equal(Sn.maakSneeuw(D, snP, snST, dag0 + 5 * 864e5, null)(0, 600), null, 'te ver vooruit'); assert.equal(Sn.samen([]), null); const o = waar('Achterjet', 660).goed[0]; assert.equal(o.sneeuw, null); assert(Number.isFinite(o.cijfer)); assert.throws(() => Sn.lees('was', { features: [], timestamps: [] }, 15));
  assert.equal(snP.length, 15); assert(Sn.adres('was', snP, dag0, dag0 + 36e5).includes('inca-v2-1h-1km?parameters=2t,2d,tp,ssrd&start=2026-12-27T23:00&end=2026-12-28T00:00&lat_lon=')); assert(Math.abs(Sn.dauw(0, 50) + 9.2) < .3 && Math.abs(Sn.natteBol(2, -3) + .1) < .5, `${Sn.dauw(0, 50)} ${Sn.natteBol(2, -3)}`);
});
test('gebieden: sneeuw weegt zwaarder dan zon, en zicht ook', () => {
  const vlak = { sun: () => .5 }, S2 = (a, b) => i => [{ len: net.trails[i].len, ele: 1500, k: gb(i) === FLA ? a : b, bult: false, jij: null, vers: 0 }], w = (x, a = FLA, b = WAG) => { const g = waar('Achterjet', 660, x).goed, v = n => g.find(o => o.G.g === n).cijfer; return v(a) - v(b); };
  assert(w({ ...vlak, sneeuw: S2('strak', 'ijs') }) > .15, 'ijs is slechter dan strak'); assert(w({ sun: i => gb(i) === FLA ? .3 : .8, sneeuw: S2('strak', 'ijs') }) > 0, 'liever strak in de schaduw dan ijs in de zon');
});
test('waar begint een piste: niet halverwege, ook niet als er even een andere piste tussen zit', () => {
  const p = (id, a, b, no, len = 100, d = 'r') => ({ id, a, b, no, d, len, g: [] }), m = C.makeNet({ nodes: Array(9).fill([0, 0, 0]), lifts: [], walks: [{ a: 3, b: 4, len: 50 }], huts: [], trails: [p(0, 0, 1, '5'), p(1, 1, 2, '6'), p(2, 2, 3, '5'), p(3, 4, 5, '5'), p(4, 1, 5, '5', 100, 'b'), p(5, 5, 6, null), p(6, 7, 8, '5')] });
  assert.deepEqual(C.begin(m), [0, 1, 4, 6]); const B = C.begin(net).map(i => net.trails[i]); assert(B.length > 57 && B.length < 90 && B.every(t => t.no), `${B.length} beginpunten`); log('beginpunten', B.length);
});
test('3D: schaduw van de bergen hetzelfde als in de rest van de app', () => {
  const { W, H, CS } = RASTER, t = new Terrain(), dem = t.dem = new Float32Array(W * H).map((_, i) => 1500 + 600 * Math.sin(i % W / 37) * Math.cos((i / W | 0) / 29)); t.top = 2100; let gelijk = 0, tot = 0;
  for (const f of [1, 4, 9, 14, 16]) { const s = sunPos(when('2026-12-27', f)), { L } = veeg(dem, W, H, CS, s, null, 8); for (let y = 90; y < H - 90; y += 7) for (let x = 90; x < W - 90; x += 7) { tot++; gelijk += L[y * W + x] > 127 === !t.blocked(x + .5, y + .5, s); } }
  assert(gelijk / tot > .96, `${(gelijk / tot * 100).toFixed(1)}% gelijk`); log('schaduw gelijk', gelijk / tot);
});
test('offline: alles staat in sw.js en de versie hoort bij de inhoud', () => {
  const at = p => new URL('../' + p, import.meta.url), html = readFileSync(at('index.html'), 'utf8'), used = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map(m => m[1]), mods = ['js/app.js', 'js/core.js', 'js/terrain.js', 'js/gebied.js', 'js/zicht.js', 'js/sneeuw.js', 'js/kaart3d.js', 'js/berg3d.js'].flatMap(f => [...readFileSync(at(f), 'utf8').matchAll(/(?:from |import\()'\.\/(.+?)'|'(data\/.+?)'/g)].map(m => m[2] ?? 'js/' + m[1]));
  for (const f of [...used, ...mods, 'data/net.json']) assert(APP.includes(f), f + ' ontbreekt in APP'); for (const f of APP) assert(f === './' || existsSync(at(f)), f); assert.equal(now, want, 'draai node tools/versie.mjs');
});

console.log(n, 'tests geslaagd');
