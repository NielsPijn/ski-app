// node test/core.test.mjs   Rekent met het echte netwerk en de echte liftstand van 25-12-2026 09:41.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../js/core.js';
const J = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const net = C.makeNet(J('../data/net.json')), today = J('./liftstand.json');
const L = nm => { const i = net.lifts.findIndex(l => l.nm === nm); assert(i >= 0, nm); return i; };
const all = { b: true, r: true, z: true }, home = net.base.Alpendorf;
const ctx = (st, t, x = {}) => { const c = { st, allow: all, t, done: new Set(), sun: () => .5, weather: () => null, ...x }; c.neck = C.bottlenecks(net, c); c.late = C.latest(net, home, c); return c; };
const openAll = { lift: net.lifts.map(() => 'open'), trail: net.trails.map(() => 'open') };
const show = process.argv.includes('-v'), log = (...a) => show && console.log(...a);
const line = o => `${o.steps.map(s => s.t === 'p' ? s.no + (s.no ? ' ' : '') + s.nm : s.t).join(' > ')} | ${(o.len / 1000).toFixed(1)} km ${o.drop} m ${o.min.toFixed(0)} min -> ${o.lifts.map(l => net.lifts[l.i].nm + '(' + l.level + ')').join('/')} | speling ${o.slack}`;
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

console.log(n, 'tests geslaagd');
