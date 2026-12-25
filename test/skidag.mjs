// Nagemaakte skidagen als gps-spoor, met bekende wachttijden. Skiet over echte pistestukken van lift naar lift.
import * as C from '../js/core.js';
const len = g => g.slice(1).reduce((s, p, j) => s + C.dist(g[j], p), 0);
const on = (g, f) => { let d = f * len(g), j = 0; while (j + 2 < g.length && d > C.dist(g[j], g[j + 1])) d -= C.dist(g[j], g[++j]); const L = C.dist(g[j], g[j + 1] || g[j]), k = L ? Math.min(1, d / L) : 0; return [0, 1].map(x => g[j][x] + ((g[j + 1] || g[j])[x] - g[j][x]) * k); };
const random = seed => { let s = seed * 7919 + 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; };

// Stukken [lijn, seconden, bezigheid] worden één punt per seconde, met gps-ruis (in meters) die langzaam verloopt.
export function trace(parts, { noise = 4, rnd = random(1), t = Date.parse('2026-12-27T08:00:00Z') } = {}) {
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(6.2832 * rnd()), pts = []; let ex = 0, ey = 0;
  for (const [g, sec, doing] of parts) for (let j = 0, n = Math.max(1, Math.round(sec)); j < n; j++) {
    ex = ex * .95 + gauss() * noise * .31; ey = ey * .95 + gauss() * noise * .31; const p = on(g, j / n); pts.push({ p: [p[0] + ey / 111320, p[1] + ex / 75470], t, doing }); t += 1000;
  }
  return pts;
}

export function skiDay(net, seed, { lifts = 10, noise = 4, first = 'Gondel Alpendorf' } = {}) {
  const rnd = random(seed), parts = [], truth = [], c = { st: { lift: net.lifts.map(() => 'open'), trail: net.trails.map(() => 'open') }, allow: {} };
  let i = net.lifts.findIndex(l => l.nm === first), come = [[net.lifts[i].g[0][0] - .002, net.lifts[i].g[0][1]], net.lifts[i].g[0]];
  for (let k = 0; k < lifts; k++) {
    const l = net.lifts[i], foot = l.g[0], min = Math.round(rnd() * rnd() * 160) / 10, from = come.findLast(p => C.dist(p, foot) > 20) || come[0], f = Math.min(1, 25 / C.dist(from, foot)), stop = [0, 1].map(x => foot[x] + (from[x] - foot[x]) * f);
    const run = [...come.slice(0, -1), stop]; parts.push([run, len(run) / 7, 'ski']); truth.push({ l: l.nm, m: min, k: parts.length });       // de rij begint 25 m voor het station
    parts.push([[stop, foot], min * 60, 'wacht'], [l.g, l.min * 60, 'lift']);
    const P = C.paths(net, [l.s.at(-1)], c, { lifts: false }), next = net.lifts.map((x, j) => j).filter(j => j !== i && P.D[net.lifts[j].s[0]] < 20 && P.D[net.lifts[j].s[0]] > 1); if (!next.length) break;
    i = next[Math.floor(rnd() * next.length)]; come = P.to(net.lifts[i].s[0]).flatMap(e => e.t === 'p' ? net.trails[e.i].g : [net.nodes[e.b].slice(0, 2)]); come.push(net.lifts[i].g[0]);
  }
  parts.push([[parts.at(-1)[0].at(-1)], 60, 'boven']);
  const pts = trace(parts, { noise, rnd }), t = parts.map(() => 0); parts.forEach((p, j) => t[j + 1] = t[j] + Math.max(1, Math.round(p[1])) * 1000);
  return { pts, truth: truth.map(q => ({ l: q.l, m: q.m, t: pts[0].t + t[q.k] })) };
}
export const toGpx = pts => `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts.map(({ p, t }) => `<trkpt lat="${p[0].toFixed(7)}" lon="${p[1].toFixed(7)}"><ele>1500</ele><time>${new Date(t).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
