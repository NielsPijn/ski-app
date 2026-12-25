// Wachttijden meten uit een gps-spoor (GPX) van een skidag. Zuivere functies, draait ook in Node.
// Wachttijd = van het moment dat je bij het dalstation stilvalt tot je omhoog gaat. Telt alleen als het spoor daarna langs die lift loopt.
import { dist, onLine } from './core.js';

export const WAIT = {
  step: 5,                     // s, op dit ritme bekijken we het spoor
  hole: 30,                    // s zonder gps terwijl je wel verplaatste: dan weten we niet wanneer je aankwam of instapte
  station: 40,                 // m, zo dicht bij het dalstation stap je in
  top: 60,                     // m, zo dicht bij het bergstation ben je boven
  near: 100,                   // m, zo ver van het station kan een rij staan
  slow: 2,                     // m/s over 20 seconden: langzamer is staan of schuifelen, sneller is skiën
  off: 45,                     // m, zo ver mag het spoor van de liftlijn afwijken
  max: 20,                     // min, langer telt als pauze
};

// Punten met een tijd, op volgorde: [{ p: [lat, lon], t: ms }]
export function readGpx(text) {
  const pts = [], num = (s, k) => { const m = new RegExp(`\\b${k}\\s*=\\s*["']([-+\\d.eE]+)`).exec(s); return m ? +m[1] : NaN; };
  for (const m of text.matchAll(/<(?:\w+:)?trkpt\b([^>]*[^/])>([\s\S]*?)<\/(?:\w+:)?trkpt>/g)) {
    const p = [num(m[1], 'lat'), num(m[1], 'lon')], t = Date.parse(/<(?:\w+:)?time>\s*([^<\s]+)/.exec(m[2])?.[1]);
    if (p.every(Number.isFinite) && Number.isFinite(t)) pts.push({ p, t });
  }
  return pts.sort((a, b) => a.t - b.t);
}

// Het spoor op een vast ritme. Een gat waarin je op je plek bleef (autopauze) is gewoon stilstaan. Verplaatste je wel, dan krijgt het stuk hole.
export function even(pts) {
  const out = [], step = WAIT.step * 1e3; let i = 0, t = pts[0]?.t, cut = true;
  while (i < pts.length) {
    const now = []; for (; i < pts.length && pts[i].t < t + step / 2; i++) now.push(pts[i].p);
    if (now.length) out.push({ p: [0, 1].map(k => now.reduce((s, p) => s + p[k], 0) / now.length), t, hole: cut });
    else {
      const a = pts[i - 1], b = pts[i], gap = b.t - a.t;
      if (gap > 36e5) { t = b.t; cut = true; continue; }                                       // een uur of meer: een nieuw stuk
      const f = (t - a.t) / gap; out.push({ p: [0, 1].map(k => a.p[k] + (b.p[k] - a.p[k]) * f), t, hole: cut || gap > WAIT.hole * 1e3 && dist(a.p, b.p) > 60 });
    }
    cut = false; t += step;
  }
  out.forEach((q, j) => { const a = out[Math.max(0, j - 2)], b = out[Math.min(out.length - 1, j + 2)]; q.v = b.t > a.t ? dist(a.p, b.p) / (b.t - a.t) * 1e3 : 0; });
  return out;
}

// Elke rit omhoog: { i: lift, on: laatste punt bij het dalstation, off: eerste punt bij het bergstation }
export function rides(net, track) {
  const all = [];
  net.lifts.forEach((l, i) => { for (const g of l.both ? [l.g, [...l.g].reverse()] : [l.g]) {
    let on = -1;
    track.forEach(({ p, t }, j) => {
      if (dist(p, g[0]) < WAIT.station) { on = j; return; }
      if (on < 0 || dist(p, g.at(-1)) >= WAIT.top) return;
      const min = (t - track[on].t) / 6e4, ds = track.slice(on, j + 1).map(q => onLine(q.p, g).d), ok = ds.filter(d => d < WAIT.off).length / ds.length;
      if (min > l.min * .5 && min < l.min * 3 + 2 && ok > .8) all.push({ i, on, off: j, foot: g[0], v: dist(g[0], g.at(-1)) / min / 60, d: ds.reduce((a, b) => a + b, 0) / ds.length });
      on = -1;
    });
  } });
  // twee liften naast elkaar: het spoor hoort bij de lift waar het het dichtst langs loopt
  return all.sort((a, b) => a.d - b.d).filter((r, k, s) => !s.slice(0, k).some(o => o.on < r.off && r.on < o.off)).sort((a, b) => a.on - b.on);
}

// Gemeten wachttijden: { rides: aantal liftritten, waits: [{ l: naam van de lift, t: aankomst in ms, m: minuten }] }
export function waits(net, pts) {
  const track = even(pts), out = [], rs = rides(net, track), base = l => l.ty === 'gondel' ? l.nm.replace(/ \d$/, '') : l.nm; let n = 0;
  rs.forEach((r, k) => {
    const l = net.lifts[r.i], prev = rs[k - 1];
    if (prev && base(net.lifts[prev.i]) === base(l) && prev.i !== r.i && track[r.on].t - track[prev.off].t < 12e4) return;     // blijven zitten in het middenstation
    n++;
    let b = r.on; while (b > 0 && track[b].v > Math.min(WAIT.slow, r.v / 2) && dist(track[b - 1].p, r.foot) < WAIT.near) b--;   // instappen: het laatste moment dat je nog stilstond
    let a = b; while (a > 0 && dist(track[a - 1].p, r.foot) < WAIT.near) a--;                  // hier kwam je bij het station
    const at = a; while (a < b && track[a].v > WAIT.slow) a++;                                 // en hier viel je stil
    const m = (track[b].t - track[a].t) / 6e4, blind = !at || track.slice(at - 1, b + 2).some(q => q.hole);
    if (!blind && m <= WAIT.max) out.push({ l: l.nm, t: track[a].t, m: Math.round(m * 10) / 10 });     // begin niet gezien, een gat of een pauze telt niet
  });
  return { rides: n, waits: out };
}

// Samenvatting van metingen: aantal, middelste, kortste en langste
export function middle(ms) {
  const a = [...ms].sort((x, y) => x - y), h = a.length >> 1;
  return { n: a.length, mid: a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2, lo: a[0], hi: a.at(-1) };
}
