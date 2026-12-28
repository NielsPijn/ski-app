// Scherm en gegevens. De rekenregels staan in core.js, zon en schaduw in terrain.js.
import * as C from './core.js';
import { Terrain, N, frameAt, BOUNDS, when } from './terrain.js';
import { Pano, bosLangs } from './pano.js';
import * as G from './gpx.js';
import * as B from './gebied.js';
import * as Z from './zicht.js';
import * as Sn from './sneeuw.js';

const $ = id => document.getElementById(id), { hm } = C;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('pw-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('pw-' + k, JSON.stringify(v)); } catch { /* vol of geblokkeerd */ } } };
const param = new URLSearchParams(location.search);          // ?nu=2026-12-28T12:00:00%2B01:00 om een ander tijdstip te bekijken
const HOUR = 36e5, FEEDS = ['snow-space-salzburg', 'shuttleberg-flachauwinkl-kleinarl'].map(x => `https://liftradar.eu/json/at/${x}.details.json`), PAST = FEEDS.map(u => u.replace('/json/', '/history/').replace('.details.', '.lifts.'));
const CAM = 'https://raw.githubusercontent.com/NielsPijn/ski-app/metingen/webcam.json';   // zon en mist volgens de webcam, elke 20 minuten uitgelezen door tools/webcam.py
const STAND = CAM.replace('webcam', 'stand');                                           // wat open is volgens snow-space.com zelf, elke 20 minuten uitgelezen door tools/liftstand.py
const km = m => (m / 1000).toFixed(1).replace('.', ',') + ' km';

let drie = null;                                                                              // de 3D-kaart, pas als je hem opent
const S = {
  net: null, st: null, files: [], lr: [], of: null, tijd: {}, stAt: null, wx: null, wxAt: null, wxMet: false, lucht: null, sun: {}, terrain: new Terrain(), load: '', loc: null, near: [], fixes: [], gps: 'uit',
  focus: new Set(store.get('focus', [])), allow: store.get('allow', { b: true, r: true, z: true }), base: store.get('base', 'Alpendorf'), done: new Set(store.get('done', [])),
  sn: null, tik: store.get('tikken', []), own: store.get('own', {}), wacht: store.get('wacht', []), run: null, doel: null, tab: 'nu', more: false, hl: null, laag: store.get('laag', 'voor'), err: {}, hist: {},
};

// ---------- tijd ----------
function clock() {
  const now = param.get('nu') ? new Date(param.get('nu')) : new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  const today = `${p.year}-${p.month}-${p.day}`, min = p.hour * 60 + +p.minute;
  const eind = C.tijden(today).close + 15;
  if (min >= 480 && min <= eind) return { today, day: today, min, klok: min, live: true };
  const d = new Date(today + 'T12:00:00Z'); if (min > eind) d.setUTCDate(d.getUTCDate() + 1);
  return { today, day: d.toISOString().slice(0, 10), min: 600, klok: min, live: false };       // buiten skitijd: vooruitblik op 10:00
}
const dag = () => new Date(S.now.day + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'long' });
function at(iso) {                                                                          // 'vandaag 13:41', 'gisteren 13:41', 'vrijdag 13:41'
  if (!iso) return null;
  const d = new Date(iso.replace(/\.\d+/, '')), z = { timeZone: 'Europe/Vienna' }, n = Math.round((Date.parse(S.now.today) - Date.parse(d.toLocaleDateString('en-CA', z))) / 864e5);
  return `${n === 0 ? 'vandaag' : n === 1 ? 'gisteren' : d.toLocaleDateString('nl-NL', { ...z, ...(n > 1 && n < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }) })} ${d.toLocaleTimeString('nl-NL', { ...z, hour: '2-digit', minute: '2-digit' })}`;
}
// 'Open' zeggen we alleen als de liften nu draaien en de stand van vandaag is. Anders zeggen we hoe het toen was.
const bron = nm => S.files.find(f => f && nm && [...f.lifts, ...f.slopes].some(x => x.name === nm)) || S.files.find(Boolean);   // de nieuwste bron die deze lift of piste kent
const draait = () => S.now.klok >= 480 && S.now.klok < C.tijden(S.now.today).close, vers = nm => draait() && !!bron(nm)?.fetched_at.startsWith(S.now.today), toen = nm => at(bron(nm)?.fetched_at);
const nuDicht = () => draait() ? 'Van vandaag is er nog geen liftstand.' : 'De liften zijn nu dicht.';
function standZin(s, own, nm) {
  if (own) return `${s === 'closed' ? 'Dicht' : 'Open'} volgens jou.`;
  if (s === 'unknown') return 'Ik weet niet of hij open is.';
  return vers(nm) ? `${s === 'closed' ? 'Dicht' : 'Open'}, stand van ${toen(nm)}.` : `${nuDicht()} ${up(toen(nm))} was hij ${s === 'closed' ? 'dicht' : 'open'}.`;
}

// ---------- gegevens ----------
async function getJson(u, ms = 15000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
async function loadStatus() {
  const old = store.get('status', null); if (old) { S.lr = old.files; volgorde(); }
  if (old && (Date.now() - old.t < HOUR || S.now.klok < 505)) return;                 // LiftRadar vraagt om hooguit één keer per uur, en vóór 08:25 is er niets nieuws
  const got = await Promise.allSettled(FEEDS.map(u => getJson(u)));
  const slim = (f, i) => f.status === 'fulfilled' && Array.isArray(f.value.lifts) ? { fetched_at: f.value.fetched_at, lifts: f.value.lifts.map(l => ({ name: String(l.name), status: l.status })), slopes: (f.value.slopes || []).map(s => ({ name: String(s.name), difficulty: s.difficulty, status: s.status })) } : old?.files?.[i] ?? null;
  S.err.status = got[0].status === 'rejected'; S.lr = got.map(slim); volgorde(); if (!S.err.status) store.set('status', { t: Date.now(), files: S.lr });
}
// De stand van het skigebied zelf gaat voor zolang hij nieuwer is dan die van LiftRadar. Ontbreekt daar iets, dan telt LiftRadar.
const ms = f => f ? Date.parse(f.fetched_at.replace(/\.\d+/, '')) : 0;
function volgorde() { S.files = (ms(S.of) > ms(S.lr[0]) ? [S.of, ...S.lr] : [...S.lr, S.of]).filter(Boolean); }
let standTry = 0;
async function loadStand() {                                                               // geeft true als er iets nieuws is
  if (!S.of) { S.of = store.get('stand', null); volgorde(); }
  if (Date.now() - standTry < 6e5) return false; standTry = Date.now();
  try { const f = await getJson(STAND); if (!Array.isArray(f.lifts) || !Array.isArray(f.slopes) || !(ms(f) > ms(S.of))) return false; S.of = f; store.set('stand', f); volgorde(); return true; } catch { return false; }   // geen bereik, of het uitlezen staat stil: dan geldt de laatste stand, met de tijd erbij
}
let pastTry = 0;
async function loadHistory() {                                                             // één keer per dag: op hoeveel dagen stond elke lift dit seizoen dicht?
  const old = store.get('historie', null); if (old) S.hist = old.v;
  if (old?.dag === S.now.today || Date.now() - pastTry < HOUR) return; pastTry = Date.now();
  try { S.hist = C.closedDays(await Promise.all(PAST.map(u => getJson(u))), `${S.now.today}T${hm(S.now.klok)}`, S.lr[0]?.fetched_at); store.set('historie', { dag: S.now.today, v: S.hist }); } catch { /* proef van LiftRadar: lukt het niet, dan zwijgt de app erover */ }
}
async function loadWeather(force) {
  const old = store.get('weer', null); if (old) { S.wx = old.v; S.wxAt = old.t; S.wxMet = !!old.met; }
  if (!force && old && old.n === 2 && Date.now() - old.t < HOUR) return;
  const zet = (v, met) => { S.wx = v; S.wxAt = Date.now(); S.wxMet = met; store.set('weer', { t: S.wxAt, n: 2, v, met }); S.err.weer = false; };
  try {
    const haal = extra => getJson(`https://api.open-meteo.com/v1/forecast?latitude=47.31,47.31,47.31,${PLEKKEN.map(p => p[1])}&longitude=13.27,13.27,13.27,${PLEKKEN.map(p => p[2])}&elevation=900,1350,1800${',1500'.repeat(PLEKKEN.length)}&hourly=temperature_2m,precipitation,cloud_cover,wind_gusts_10m${extra}&timezone=Europe%2FVienna&past_days=2&forecast_days=7`), w = await haal(',wind_speed_800hPa,wind_direction_800hPa').catch(e => { if (e.message !== '400') throw e; return haal(''); });     // wind op ongeveer 1.950 m. Kent de dienst die niet, dan zonder
    if (!Array.isArray(w) || w.length < 3) throw Error('weer');
    zet(w.map(x => ({ time: x.hourly.time, T: x.hourly.temperature_2m, P: x.hourly.precipitation, c: x.hourly.cloud_cover, g: x.hourly.wind_gusts_10m, h: x.hourly.wind_speed_800hPa, d: x.hourly.wind_direction_800hPa })), false);
  } catch {                                                                                  // tweede keus: MET Norway. Een bericht van Open-Meteo tot 6 uur oud is meer waard, want daar zitten wind en gevallen sneeuw in
    S.err.weer = true; if (old?.n === 2 && !old.met && Date.now() - old.t < 6 * HOUR) return;
    try { zet(C.metWeer(await Promise.all([[47.31, 13.27, 900], [47.31, 13.27, 1350], [47.31, 13.27, 1800], ...PLEKKEN.map(p => [p[1], p[2], 1500])].map(([a, b, h]) => getJson(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${a}&lon=${b}&altitude=${h}`)))), true); } catch { /* ook niet: dan geldt het laatste bericht, met de tijd erbij, of geen */ }
  }
}
// Sneeuw en zicht per gebied, van GeoSphere (zie zicht.js). Lukt het niet, dan geldt wat we het laatst kregen, met de tijd erbij, of zegt de app dat hij het niet weet.
let toppen = null, luchtTry = 0;
async function loadLucht(force) {                                                          // geeft true als er iets nieuws is
  GG ??= B.maakGebieden(S.net); toppen ??= Z.toppen(S.net, GG);
  if (!S.lucht) { const o = store.get('lucht', null); S.lucht = o?.id === S.net.id ? o : { id: S.net.id }; }
  const L = S.lucht, nu = Date.now(), oud = { uur: force || !(nu - L.uurT < HOUR), kort: S.now.live && (force || !(nu - L.kortT < HOUR / 4)) }; if (!oud.uur && !oud.kort || !force && nu - luchtTry < 3e5) return false; luchtTry = nu;
  const morgen = new Date(Date.parse(S.now.today) + 864e5).toISOString().slice(0, 10), haal = async (k, eind) => { if (!oud[k]) return false; const D = Z.lees(k, await getJson(Z.adres(k, toppen, eind), 25000), toppen.length); L[k] = k === 'uur' ? Z.plak(L.uur, D, when(S.now.today, 0) - 8 * HOUR) : D; L[k + 'T'] = nu; return true; };
  const R = await Promise.allSettled([haal('uur', `${morgen}T17:00`), haal('kort')]); S.err.lucht = R[0].status === 'rejected'; if (!R.some(x => x.value)) return false; luchtNu.k = null; store.set('lucht', L); return true;
}
// Hoe de sneeuw ligt (zie sneeuw.js): het gemeten weer van de laatste dagen en de verwachting, van GeoSphere. Wat we al hebben vragen we niet nog eens
let snP = null, snST = null, snTry = 0;
async function loadSneeuw(force) {                                                         // geeft true als er iets nieuws is
  GG ??= B.maakGebieden(S.net); snP ??= Sn.plekken(S.net, GG); if (!S.sn) { const o = store.get('sneeuw', null); S.sn = o?.id === S.net.id ? o : { id: S.net.id }; }
  const L = S.sn, nu = Date.now(), n = snP.length; if (!force && nu - L.t < HOUR || nu - snTry < 3e5) return false; snTry = nu; const van = when(S.now.today, 0) - 8 * HOUR - Sn.SNEEUW.terug * 24 * HOUR, laatst = L.was?.T.at(-1) ?? 0, uur = Math.floor(nu / HOUR) * HOUR, morgen = new Date(Date.parse(S.now.today) + 864e5).toISOString().slice(0, 10);
  const R = await Promise.allSettled([getJson(Sn.adres('was', snP, Math.max(van, laatst - 6 * HOUR), uur), 25000).then(j => { const D = Sn.lees('was', j, n); L.was = laatst > van ? Z.plak(L.was, D, van) : D; }), getJson(Sn.adres('wordt', snP, null, Date.parse(`${morgen}T17:00Z`)), 25000).then(j => { L.wordt = Sn.lees('wordt', j, n); })]);
  if (!R.some(x => x.status === 'fulfilled')) return false; if (R.every(x => x.status === 'fulfilled')) L.t = nu; store.set('sneeuw', L); return true;
}
const middernacht = () => when(S.now.day, 0) - 8 * HOUR, reeksNu = () => { const L = S.sn, k = L && `${L.was?.T.at(-1)},${L.wordt?.T[0]}`; if (reeksNu.k !== k) { reeksNu.k = k; reeksNu.D = L ? Sn.reeks(L.was, L.wordt, snP) : null; } return reeksNu.D; };
function sneeuwNu(metTik = true) {                                                           // (piste, minuut) => hoe hij ligt, of null als de app het niet weet
  const D = reeksNu(); if (!D) return null; const tab = sunTable(S.now.day), T = metTik ? S.tik.filter(q => q.dag === S.now.day) : [], k = [reeksNu.k, S.now.day, !!tab, metTik && T.map(q => [q.van, q.k, q.bult]).join()].join(), M = sneeuwNu.M ??= {}; if (M[metTik]?.k === k) return M[metTik].f;
  snST ??= Sn.stukken(S.net, B.gebiedVan); return (M[metTik] = { k, f: Sn.maakSneeuw(D, snP, snST, middernacht(), tab && ((i, m) => m < 480 || m > 990 ? 0 : sunAt(i, m, tab)), T) }).f;
}
// Hoe hoog de wolken hangen (zie LADDER in zicht.js). Alleen nodig voor 3D, dus pas gevraagd als je dat opent
let ladderTry = 0;
async function loadLadder() {
  const L = S.ladder, nu = Date.now(), nodig = [['uurHoog', !(nu - L.uurHoogT < HOUR)], ['kortHoog', S.now.live && !(nu - L.kortHoogT < HOUR / 4)]].filter(x => x[1]); if (!nodig.length || nu - ladderTry < 3e5) return false; ladderTry = nu;
  const morgen = new Date(Date.parse(S.now.today) + 864e5).toISOString().slice(0, 10), R = await Promise.allSettled(nodig.map(async ([k]) => { const D = Z.lees(k, await getJson(Z.adres(k, Z.LADDER, k === 'uurHoog' && `${morgen}T17:00`), 25000), Z.LADDER.length); L[k] = k === 'uurHoog' ? Z.plak(L[k], D, when(S.now.today, 0) - 8 * HOUR) : D; L[k + 'T'] = nu; }));
  if (!R.some(x => x.status === 'fulfilled')) return false; store.set('ladder', L); return true;
}
// (gebied, minuut) => sneeuwval, sneeuwgrens en wolken op de toppen. Ziet de webcam nu iets anders dan de verwachting, dan is die verwachting over wolken voor de komende 3 uur niets waard.
function luchtNu() {
  if (!S.lucht?.uur && !S.lucht?.kort) return null; const x = camera(), k = [S.now.day, x?.beeld].join(); if (luchtNu.k === k) return luchtNu.f;
  const L = Z.maakLucht(S.lucht.uur, S.lucht.kort, toppen), t0 = when(S.now.day, 0) - 8 * HOUR, f = (g, t) => L(g, t0 + t * 6e4), n = x && f(2, x.m)?.nevel; luchtNu.k = k; luchtNu.mis = n != null && (x.weer === 'mist' ? n < .2 : n >= .5);
  return luchtNu.f = luchtNu.mis ? (g, t) => { const v = f(g, t); return v && t < x.m + 180 ? { ...v, nevel: null } : v; } : f;
}
let camTry = 0;
async function loadCam() {
  const old = store.get('camera', null); if (old) S.cam = old;
  if (!S.now.live || Date.now() - camTry < 6e5) return; camTry = Date.now();
  try { const c = await getJson(CAM); if (Array.isArray(c.reeks)) { S.cam = c.reeks.filter(x => x.weer in CAMW); store.set('camera', S.cam); } } catch { /* geen bereik: dan telt het laatste beeld, tot het een uur oud is */ }
}
const CAMW = { zon: .1, half: .5, wolken: .9, mist: 1 }, klok = iso => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)).split(':'); return p[0] * 60 + +p[1]; };
const vandaag = x => new Date(x.beeld).toLocaleDateString('en-CA', { timeZone: 'Europe/Vienna' }) === S.now.today;
const beelden = () => S.now.live ? (S.cam ?? []).filter(vandaag).map(x => ({ ...x, m: klok(x.beeld) })).filter(x => x.m <= S.now.klok + 5) : [];
function camera() { const x = beelden().at(-1); return x && S.now.klok - x.m <= 60 ? x : null; }          // het laatste webcambeeld telt alleen als het van vandaag is en hooguit een uur oud
// Het webcambeeld dat het meeste zegt over een tijdstip, en hoe zwaar het telt: een halfuur lang helemaal, daarna steeds minder.
function beeldBij(min, day) {
  let r = null; if (day !== S.now.today) return r;
  for (const x of beelden()) { const d = min - x.m, w = d >= 0 ? S.now.klok - x.m <= 60 || d <= 60 ? klem(1 - (d - 30) / 90) : 0 : klem(1 - (-d - 30) / 30); if (w > 0 && (!r || w > r.w || w === r.w && Math.abs(d) < Math.abs(min - r.x.m))) r = { x, w }; }
  return r;
}
// Hoeveel wolken waar? Het weerbericht komt van vijf plekken en de webcam verbetert het in de buurt van de Flying Mozart: tot 5 km helemaal, op 15 km niet meer (aanname).
// Geeft een functie (hoogte, breedte, lengte) die 0 tot 1 teruggeeft, of null als de app niets weet.
const klem = v => Math.max(0, Math.min(1, v)), afst = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 75.4);
const PLEKKEN = [['Flachau', 47.349, 13.386], ['Wagrain', 47.333, 13.308], ['Alpendorf', 47.322, 13.197], ['Flachauwinkl', 47.298, 13.391], ['Kleinarl', 47.283, 13.319]], MOZART = [47.3257, 13.3472];
const uurNr = (min, day) => S.wx ? S.wx[0].time.indexOf(`${day}T${hm(Math.floor(min / 60) * 60)}`) : -1;
function wolken(min, day = S.now.day) {
  const i = uurNr(min, day), u = min % 60 / 60, plek = S.wx?.length > 3 ? S.wx.slice(3) : S.wx?.slice(0, 1) ?? [], F = i < 0 ? [] : plek.map(w => w.c[i] == null ? null : klem((w.c[i] + ((w.c[i + 1] ?? w.c[i]) - w.c[i]) * u) / 100)), weer = F.length > 0 && F.every(v => v != null), k = beeldBij(min, day);
  const bericht = (la, lo) => { if (!weer) return null; let s = 0, n = 0; F.forEach((v, j) => { const g = la == null || F.length === 1 ? 1 : 1 / (afst([la, lo], PLEKKEN[j].slice(1)) ** 2 + 1); s += g * v; n += g; }); return s / n; };
  // Wolken of mist boven: dan is er beneden ook geen zon. Mist in het dal: grijs onder 1.000 m. Tot waar die reikt weten we niet, dus van 1.000 tot 1.400 m geldt het weerbericht.
  const op = (ele, la, lo) => { const v = bericht(la, lo), c = !k ? null : !k.x.dalmist || ele >= 1400 ? CAMW[k.x.weer] : ele < 1000 ? 1 : null; if (c == null) return v; if (v == null) return k.w > .5 ? c : null; return v + (c - v) * k.w * (la == null ? 1 : klem(1 - (afst([la, lo], MOZART) - 5) / 10)); };
  return { op, bericht, weer, cam: k, sleutel: [900, 1200, 1800].flatMap(e => PLEKKEN.map(p => op(e, p[1], p[2])?.toFixed(2))).join() };
}
const LUCHT = c => c > .8 ? 'Bewolkt' : c > .4 ? 'Zon en wolken' : 'Zonnig';
const waarZon = w => { const v = PLEKKEN.map(p => [w.op(1500, p[1], p[2]), p[0]]).sort((a, b) => a[0] - b[0]); return w.weer && v.at(-1)[0] - v[0][0] > .3 ? `, meeste kans op zon bij ${v[0][1]}` : ''; };
// Klopt het weerbericht met wat de webcam zag? Verschil boven 0,3 noemen we.
const scheelt = x => { const v = wolken(x.m, S.now.today).bericht(...MOZART); return v == null ? null : CAMW[x.weer] - v; };
const oordeel = d => d == null ? '' : d > .3 ? 'minder zon dan voorspeld' : d < -.3 ? 'meer zon dan voorspeld' : 'klopt met het weerbericht';
function luchtTekst(min) {                                                                    // de regel onder de schuif: wat voor lucht, waar, en hoe we dat weten
  const w = wolken(min), v = PLEKKEN.map(p => w.op(1500, p[1], p[2])).filter(c => c != null); if (!v.length) return 'Wolken onbekend: dit is de zon bij een heldere lucht';
  const k = w.cam && w.cam.w > .5 ? w.cam.x : null, o = k && oordeel(scheelt(k)), nu = min > S.now.min && camera(), d = nu ? scheelt(nu) : null, mis = Math.abs(d ?? 0) > .3 && oordeel(d);
  return `${LUCHT(v.reduce((a, c) => a + c) / v.length)}${waarZon(w)}${k?.dalmist ? ', mist in het dal' : ''}. ${k ? `Webcam ${hm(k.m)}${o ? ': ' + o : ''}` : `Volgens het weerbericht${mis ? `, maar dat zat er om ${hm(nu.m)} naast: ${mis}` : ''}`}`;
}
function camUit() {                                                                          // de uitlezing kan stilstaan (GitHub zet hem uit na 60 dagen stilte, of de camera hapert): dan zeggen we dat
  if (!S.now.live || S.now.klok < 600 || camera()) return ''; const x = (S.cam ?? []).at(-1);
  return `<p>De webcam doet nu niet mee${x ? `: het laatste beeld is van ${at(x.beeld)}` : ''}. Zon en wolken komen alleen uit het weerbericht.</p>`;
}
function klopte() {                                                                          // hoe goed het weerbericht het vandaag deed, geteld per webcambeeld
  const d = beelden().map(scheelt).filter(x => x != null); return d.length < 3 ? '' : `<p>Het weerbericht klopte vandaag bij ${d.filter(x => Math.abs(x) <= .3).length} van de ${d.length} webcambeelden.</p>`;
}
function weather(ele, min, day = S.now.day, plek = []) {
  const v = voorspeld(ele, min, day), c = wolken(min, day).op(ele, ...plek);
  return v ? { ...v, cloud: c ?? v.cloud } : c != null ? { T: null, cloud: c } : null;
}
// Geen weerbericht, en de webcam ziet wolken of mist: dan weten we niet of de zon later doorkomt, en is zon bij een heldere lucht een valse belofte
const grijs = () => { const x = camera(); return !!x && (x.weer === 'wolken' || x.weer === 'mist') && !voorspeld(1500, S.now.min, S.now.day); };
function voorspeld(ele, min, day) {
  if (!S.wx) return null;
  const i = uurNr(min, day); if (i < 0 || S.wx[0].T[i] == null) return null;
  const E = [900, 1350, 1800], a = ele < 1350 ? 0 : 1, u = Math.max(-.5, Math.min(1.6, (ele - E[a]) / 450)), g = (k, j) => { const p = S.wx[a][k][j] ?? 0, q = S.wx[a + 1][k][j] ?? 0; return p + (q - p) * u; };
  let fresh = 0, rain = 0, melt = false; if (i < 24 || S.wx[a].P.slice(i - 24, i + 1).some(p => p == null)) fresh = rain = melt = null;       // niet het hele etmaal bekend: dan weten we niet hoeveel er viel
  if (fresh != null) for (let j = Math.max(0, i - 36); j <= i; j++) { const T = g('T', j), P = Math.max(0, g('P', j)); if (T > 1.5) melt = true; if (j >= i - 24) T <= 1 ? fresh += P : rain += P; }   // 1 mm neerslag onder 1 graad = ongeveer 1 cm sneeuw
  return { T: g('T', i), P: Math.max(0, g('P', Math.min(i + 1, S.wx[0].P.length - 1))),            // neerslag bij 13:00 is wat er tussen 12:00 en 13:00 valt, dus voor het komende uur eentje verder
    cloud: Math.max(0, Math.min(1, g('c', i) / 100)), wind: S.wx[a].g[i] == null ? null : g('g', i), wind8: S.wx[0].h?.[i] ?? null, van: S.wx[0].d?.[i] ?? null, fresh, rain, melt };
}
const pack = a => btoa(String.fromCharCode(...a)), unpack = s => Uint8Array.from(atob(s), c => c.charCodeAt());
function sunTable(day) {
  if (S.sun[day]) return S.sun[day];
  const key = 'zon-' + day, id = S.net.id, o = store.get(key, null);
  if (o && o.id === id) return S.sun[day] = { trails: unpack(o.t), huts: unpack(o.h) };
  if (!S.terrain.dem) return null;
  const r = S.terrain.day(S.net, day); store.set(key, { id, t: pack(r.trails), h: pack(r.huts) }); return S.sun[day] = r;
}
const sunAt = (i, min, tab) => { if (!tab) return null; const f = frameAt(min), a = Math.floor(f), b = Math.min(N - 1, a + 1), v = tab.trails[i * N + a]; return (v + (tab.trails[i * N + b] - v) * (f - a)) / 200; };
let terrainJob = null;
const needTerrain = () => terrainJob ??= S.terrain.load((n, t) => { S.load = `Zonkaart laden: ${n} van ${t} (eenmalig)`; const e = $('laad'); if (e) e.textContent = S.load; }).then(() => { S.load = ''; S.err.zon = false; for (const k of Object.keys(localStorage)) if (k.startsWith('pw-zon-') && k.slice(7) < S.now.today) localStorage.removeItem(k); }, () => { terrainJob = null; S.load = ''; S.err.zon = true; });

// ---------- context voor de rekenkern ----------
function recompute() {
  if (S.own.day !== S.now.today) S.own = { day: S.now.today, v: {} };
  S.st = C.readStatus(S.net, S.files, S.own.v); S.tijd = C.tijden(S.now.day, S.base);
  const c = { ...S.tijd, st: S.st, allow: S.allow }, down = { ...c, af: true }, by = C.latest(S.net, home(), down); S.neck = C.bottlenecks(S.net, c);
  S.late = C.latest(S.net, home(), c).map((x, n) => x < 0 ? by[n] : x);                 // kom je er op ski's niet, dan telt een lift omlaag ook als weg naar huis
  S.any = C.latest(S.net, home(), { ...S.tijd, st: S.st, allow: {}, af: true });                   // met alle kleuren aan
}
const home = () => S.net.base[S.base] || S.net.base.Alpendorf;
function ctx() { const tab = sunTable(S.now.day); return { st: S.st, allow: S.allow, t: S.now.min, day: S.now.day, done: S.done, neck: S.neck, late: S.late, sun: (i, m) => sunAt(i, m, tab), weather: (e, m, p) => weather(e, m, S.now.day, p), sneeuw: sneeuwNu() }; }

// ---------- bouwstenen ----------
const KL = { b: 'blauw', r: 'rood', z: 'zwart' }, SOORT = { b: 'blauwe piste', r: 'rode piste', z: 'zwarte piste' };
const badge = s => s.no ? `<span class="no ${s.d}" aria-label="piste ${esc(s.no)}, ${KL[s.d]}">${esc(s.no)}</span>` : `<span class="no ${s.d}" aria-label="${SOORT[s.d]}">&nbsp;</span>`;
const ic = (n, k = '') => `<svg class="ic i-${n} ${k}" aria-hidden="true"><use href="#i-${n}"/></svg>`;                       // tekeningen staan in index.html
const naam = t => (t.nm || SOORT[t.d]).replace(/ (blauw|rood|zwart)$/, '');                                           // de kleur staat al op het bordje
const maten = o => `${km(o.len)} · ${o.drop} m omlaag · ongeveer ${Math.max(1, Math.round(o.min))} min`;
const names = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' of ' + a.at(-1) : a[0] || '';
const shut = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} en ${a.at(-1)} zijn dicht` : `${a[0]} is dicht`;
const uniq = a => [...new Set(a)];
const stepList = st => `<ol class="st">${st.map(s => s.t === 'p' ? `<li>${badge(s)}<span>${esc(up(naam(s)))} <span class="mut">${km(s.len)}</span></span></li>` : s.t === 'l' ? `<li class="l">${ic('lift')}<span>${s.af ? 'Met de lift omlaag' : 'Lift'}: ${esc(s.nm)}${S.st.lift[s.i] === 'unknown' ? ' <span class="mut">(status onbekend)</span>' : ''}</span></li>` : `<li>${ic('loop')}<span>Stukje lopen, ${s.len} m</span></li>`).join('')}</ol>`;
const title = o => { const p = o.steps.filter(s => s.t === 'p'), big = p.filter(s => s.len > .12 * o.len); return up(uniq((big.length ? big : p).map(naam)).slice(0, 3).join(', ')); };
function sheet(kop, html, on) { $('bladin').innerHTML = `<header class="bkop">${kop.startsWith('<') ? kop : `<h1>${kop}</h1>`}<button data-dicht aria-label="Sluiten">${ic('sluit')}</button></header>${html}`; on?.($('bladin')); drie?.uit(); if (!$('blad').open) $('blad').showModal(); $('bladin').focus({ preventScroll: true }); $('blad').scrollTop = 0; }
const closeSheet = () => $('blad').open && $('blad').close();
$('blad').addEventListener('close', () => { naPlek = null; if (S.tab === 'kaart' && S.laag === 'drie') drie?.open(); });
$('blad').addEventListener('click', e => { if (e.target === $('blad') || e.target.closest('[data-dicht]')) closeSheet(); });
{ let y = null; const b = $('blad'), dy = e => Math.max(0, e.changedTouches[0].clientY - y);                                 // aan de bovenkant omlaag vegen sluit ook, zoals overal op de iPhone
  b.addEventListener('touchstart', e => { y = e.target.closest('.bkop') && !e.target.closest('button') ? e.touches[0].clientY : null; }, { passive: true });
  b.addEventListener('touchmove', e => { if (y != null) b.style.transform = `translateY(${dy(e)}px)`; }, { passive: true });
  for (const n of ['touchend', 'touchcancel']) b.addEventListener(n, e => { if (y == null) return; const ver = n === 'touchend' && dy(e) > 70; y = null; b.style.transform = ''; if (ver) closeSheet(); }); }

// Zelf gemeten wachttijd bij een lift, uit GPX-bestanden. Geen meting: dan ook geen minuten.
const waited = i => { const a = S.wacht.filter(w => w.l === S.net.lifts[i].nm).map(w => w.m); return a.length ? G.middle(a) : null; };
const minuten = m => m < .5 ? 'minder dan 1 min' : Math.round(m) + ' min', metingen = n => `${n} meting${n === 1 ? '' : 'en'}`;
const feit = (n, t, breed, k) => `<li${breed ? ' class="breed"' : ''}>${ic(n, k)}<span>${t}</span></li>`;
function queueLine(o) {
  const l = o.lifts[0], nm = esc(S.net.lifts[l.i].nm), w = waited(l.i), m = w && `${minuten(w.mid)} (${metingen(w.n)})`;
  if (!l.level) return m && (w.mid >= 5 || S.focus.has('rustig')) ? feit('rij', `Gemeten wachttijd bij ${nm}: ${m}`, 1, w.mid >= 5 ? '' : 'stil') : S.focus.has('rustig') ? feit('rij', `Rij: geen knelpunt bekend bij ${nm}`, 1, 'stil') : '';
  return !m && !S.focus.has('rustig') ? '' : feit('rij', `${l.level > 1 ? 'Grote kans' : 'Kans'} op een rij bij ${nm}: ${esc(l.why.join(', '))}${m ? `. Gemeten: ${m}` : ''}`, 1);
}
function facts(o, stuck, hurry, zelfde) {                                                      // zelfde: sneeuw en lucht zijn overal gelijk en staan al in het advies
  const r = [];
  if (o.snow && !zelfde) { r.push(feit('sneeuw', sneeuwTekst(o.snow))); if (o.snow.bult >= .25) r.push(feit('bult', 'Kans op bulten')); }
  if (o.sun == null) r.push(feit('zon', 'Zon: nog niet berekend', 0, 'half'));
  else if (o.w?.cloud > .8) { if (!zelfde) r.push(feit('wolk', 'Bewolkt, weinig zon')); }
  else r.push(o.sun <= .05 ? feit('schaduw', 'In de schaduw') : feit('zon', o.sun >= .95 ? 'Volop zon' : Math.round(o.sun * 100) + '% zon', 0, o.sun < .5 ? 'half' : ''));
  if (S.done.size) r.push(o.fresh < .25 ? feit('check', 'Al gedaan', 0, 'stil') : feit('nieuw', o.fresh > .7 ? 'Nieuw voor jou' : 'Deels nieuw'));
  r.push(queueLine(o));
  if (o.lifts[0].early) { const i = o.lifts[0].i; r.push(feit('klok', `${esc(S.net.lifts[i].nm)} gaat pas om ${hm(C.opens(S.net, i, S.now.day))} open`, 1, 'let')); }
  if (o.unknown > .3) r.push(feit('vraag', 'Onbekend of deze pistes open zijn, let op de borden', 1));
  if (!stuck && o.slack != null) {
    if (o.slack === -Infinity) r.push(feit('let', `Van daar kom je ${S.any[o.end] < 0 ? "op ski's" : `met alleen ${kleuren(true)}`} niet terug in ${esc(S.base)}${S.any[o.end] < 0 ? dichtDoor(o.end) : ''}`, 1));
    else if (o.slack < 0) r.push(feit('let', `Dan haal je de laatste lift naar ${esc(S.base)} waarschijnlijk niet`, 1));
    else if (!hurry && o.slack < C.RULES.warn / 2 && needsLift(o.end)) r.push(feit('klok', `Daarna uiterlijk om ${hm(S.now.min + o.min + o.slack)} richting ${esc(S.base)}`, 1, 'let'));
  }
  return r.join('');
}
const kleuren = on => Object.keys(KL).filter(k => (S.allow[k] !== false) === on).map(k => KL[k]).join(' en ');
const dichtDoor = n => { const b = C.blockers(S.net, n, home(), { st: S.st, allow: S.allow, af: true }); return b.length ? `: ${esc(shut(b))}` : ''; };
// Geen weg terug: door dichte liften of pistes, of door de kleuren die je zelf koos.
function noWay(start) {
  const T = S.now.min, b = esc(S.base), bus = 'Kijk op de borden, of reken op bus of taxi.';
  if (S.any[start] < 0) { const d = dichtDoor(start); return [`Op ski's kom je ${S.now.live ? 'nu ' : ''}niet terug in ${b}.`, `${d ? `${d.slice(2)} volgens de stand van ${toen()}.` : 'Er is geen open route.'} ${bus}`]; }
  const one = Object.keys(KL).find(k => S.allow[k] === false && C.latest(S.net, home(), { ...S.tijd, st: S.st, allow: { ...S.allow, [k]: true }, af: true })[start] >= 0);
  return [`Met alleen ${kleuren(true)} kom je niet terug in ${b}.`, S.any[start] < T ? bus : `Met ${one ? KL[one] : kleuren(false)} erbij wel, uiterlijk om ${hm(S.any[start])}. Kleuren kies je bij Meer.`];
}
// Er is een weg terug, maar de tijd wordt krap of is al voorbij.
function getGoing(way) {
  const T = S.now.min, b = esc(S.base), knop = `<div class="rij vast"><button class="hoofd" data-terug>${ic('huis')}Route terug</button></div>`;
  if (T <= way.late) return [`Ga uiterlijk om ${hm(way.late)} richting ${b}.`, `Daarna haal je de laatste liften misschien niet meer. ${oftenShut(way.p, 1)}`, knop];
  if (T <= way.fast) return [`Ga nu meteen richting ${b}.`, `De laatste lift haal je alleen nog als er nergens een rij staat, en als je om ${hm(way.fast)} weg bent. Lukt dat niet, reken dan op bus of taxi.`, knop];
  return [`Je haalt ${b} vandaag niet meer op ski's.`, `De liften sluiten om ${hm(S.tijd.close)}. Reken op bus of taxi.`, ''];
}
const meld = ([kop, uitleg, knop = ''], teken = 'let', k = '') => `<div class="meld ${k}">${ic(teken)}<div><p><b>${kop}</b></p><p>${uitleg}</p>${knop}</div></div>`;
const needsLift = n => { const P = C.paths(S.net, [n], { st: S.st, allow: S.allow }, { lifts: false }); return !home().some(b => P.D[b] < Infinity); };

// ---------- waar is het goed? ----------
const KANT = g => B.GEBIED[g].replace('Kant', 'kant'), graad = t => String(Math.round(t)).replace('-', '\u2212') + '°', enz = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} en ${a.at(-1)}` : a[0] || '';
const liftNm = a => { const b = uniq(a).map(i => esc(S.net.lifts[i].nm).replace('-', '\u2011')); return b.length > 2 ? `${b[0]}, ${b[1]} en nog ${b.length - 2}` : enz(b); };
let GG = null, ligt = null, ligtBezig = false, advies = [];
async function ligging() {                                                                    // één keer rekenen en bewaren: hoe beschut en hoe bosrijk ligt elke piste?
  if (ligt || ligtBezig) return; const o = store.get('ligging', null); if (o?.id === S.net.id) { ligt = { luw: unpack(o.l), bos: unpack(o.b) }; return; }
  if (!S.terrain.dem) { needTerrain().then(() => { if (S.terrain.dem) ligging(); }); return; }
  ligtBezig = true; try { ligt = { luw: S.terrain.luwte(S.net), bos: await bosLangs(S.net) }; store.set('ligging', { id: S.net.id, l: pack(ligt.luw), b: pack(ligt.bos) }); if (S.tab === 'nu') render(); } catch { /* dan weet de app niets van bos en luwte, en zegt hij er niets over */ } ligtBezig = false;
}
function mistBij(t, ele, plek) {                                                              // alleen de webcam kan mist zien, en alleen in de buurt. Anders: null, weet ik niet
  const n = S.now.min, k = beeldBij(t > n && t <= n + 90 ? n : t, S.now.day);                  // voor wie nu vertrekt telt voor elke kant hetzelfde beeld, hoe lang de reis ook is
  if (!k || k.w < .5 || ele < 1300 || afst(plek, MOZART) > 8) return null; if (afst(plek, MOZART) > 3 && GG.some(G => G.plek === plek && luchtNu()?.(G.g, t)?.nevel != null)) return null;   // verderop zegt de verwachting voor die plek meer dan een camera op een andere berg
  return k.x.weer === 'mist';
}
function gebCtx() {
  ligging(); const W = new Map(), c = ctx();
  return { ...c, wolk: t => { if (!W.has(t)) W.set(t, wolken(t).op); return W.get(t); }, weer: (e, t, p) => weather(e, t, S.now.day, p), mist: mistBij, verderop, lucht: luchtNu(), grijs: grijs(), bos: ligt && Array.from(ligt.bos, v => v / 200), luw: ligt && ((i, van) => { const f = van / 45, a = Math.floor(f) % 8, u = f % 1; return (ligt.luw[i * 8 + a] * (1 - u) + ligt.luw[i * 8 + (a + 1) % 8] * u) / 200; }) };
}
const verderop = o => afst(o.G.plek, MOZART) > 3;                                              // de webcam staat op de grens van Wagrain en Flachau. Op 26-12-2026 was het daar dicht, terwijl bij de Shuttleberg beneden de zon scheen
function zonZin(o) {
  const z = o.zonT, om = o.wolk == null ? ' bij een heldere lucht' : '';
  if (o.geo == null || !z) return ['zon', 'Zon: nog niet berekend', 'half'];
  if (o.mist) return ['wolk', verderop(o) ? 'Misschien mist: die hangt bij Flying Mozart 2' : 'Mist of lage wolken, volgens de webcam'];
  if (o.mist == null && o.nevel >= .5) return ['wolk', 'Waarschijnlijk in de wolken, dus weinig zon'];
  if (o.wolk > .8) return ['wolk', 'Bewolkt, weinig zon verwacht'];
  if (o.wolk == null && o.zon == null) return ['wolk', 'Of de zon doorkomt weet ik niet: wolken op de webcam, en geen weerbericht'];
  if (z.nooit) return o.wolk > .6 && o.geo >= .5 ? ['wolk', 'Veel wolken, af en toe zon'] : o.wolk > .4 && o.geo >= .5 ? ['zon', 'Zon en wolken', 'half'] : o.geo < .15 ? ['schaduw', 'In de schaduw'] : ['zon', `Een deel van de pistes in de zon${om}`, 'half'];
  return z.nu ? ['zon', (z.tot ? `Vooral zon tot ongeveer ${hm(z.tot)}` : 'Vooral zon tot het eind van de middag') + om] : ['zon', `Vooral zon vanaf ongeveer ${hm(z.van)}${z.tot ? ` tot ${hm(z.tot)}` : ''}${om}`, 'half'];
}
// Hoe goed zie je? null als de app het niet weet
const ZICHT = { 'slecht mist': 'Slecht zicht', 'slecht nevel': 'Slecht zicht op de toppen', 'slecht sneeuw': 'Slecht zicht door sneeuwval', 'matig nevel': 'Matig zicht: kans op lage wolken op de toppen', 'matig sneeuw': 'Matig zicht door sneeuwval', 'matig vlak': 'Matig zicht: vlak licht, hobbels zie je slecht', 'goed ': 'Goed zicht' };
const zichtZin = o => { const z = B.zichtVan(o); return z ? ZICHT[`${z.k} ${z.door}`] + (z.door === 'sneeuw' && o.bos >= .5 ? '. Langs bos zie je meer' : '') : ''; };
// Wanneer sneeuwt het? Tijden op het kwartier voor de komende 3 uur, daarna op het uur
const EIND = 990, cm = v => v < 1 ? 'minder dan 1\u00a0cm' : `ongeveer ${Math.round(v)}\u00a0cm`, BIJ = (...a) => { const k = a.filter(g => g === 2 || g === 3).map(g => KANT(g).replace('kant van ', '')), n = a.filter(g => g < 2).map(KANT); return enz([n.length && `bij ${enz(n)}`, k.length && `aan de kant van ${enz(k)}`, a.includes(4) && 'op de Shuttleberg'].filter(Boolean)); };
const duur = (a, b, van, kort) => a <= van && b >= EIND ? 'de rest van de dag' : a <= van ? `tot ${kort ? '' : 'ongeveer '}${hm(b)}` : b >= EIND ? `vanaf ${kort ? '' : 'ongeveer '}${hm(a)}` : kort ? `${hm(a)}\u2013${hm(b)}` : `van ongeveer ${hm(a)} tot ${hm(b)}`;
const beginNu = () => S.now.live ? Math.max(480, S.now.min) : 480;
function buiZin(g, van, kort) {                                                              // voor één gebied. '' als het droog blijft, null als de app het niet weet
  const L = luchtNu(), b = L && Z.buien(L, g, van, EIND); if (!b) return null; if (!b.length) return '';
  const s = b.reduce((a, x) => a + x.sneeuw, 0), n = b.reduce((a, x) => a + x.regen, 0), nat = n > s;
  return `${nat ? 'Regen' : 'Sneeuw'} ${b.slice(0, 2).map(x => duur(x.van, x.tot, van, kort)).join(' en ')}${nat ? '' : `, ${kort ? cm(s).replace('ongeveer ', '').replace('minder dan', '&lt;') : cm(s)}`}`;
}
function buiRegel() {                                                                        // voor alle gebieden samen: wanneer, waar het meest, en tot hoe hoog het regent. null als de app het niet weet
  const L = luchtNu(), van = beginNu(); if (!L) return null; const R = GG.map(G => [G.g, Z.buien(L, G.g, van, EIND)]).filter(x => x[1]); if (!R.length) return null;
  const N = R.filter(x => x[1].length).map(([g, b]) => ({ g, van: b[0].van, tot: b.at(-1).tot, s: b.reduce((a, x) => a + x.sneeuw, 0), n: b.reduce((a, x) => a + x.regen, 0), lim: b.reduce((a, x) => a + x.lim * (x.sneeuw + x.regen), 0) / b.reduce((a, x) => a + x.sneeuw + x.regen, 0) })).sort((a, b) => b.s + b.n - a.s - a.n); if (!N.length) return '';
  const som = k => N.reduce((a, x) => a + x[k], 0), nat = som('n') > som('s'), top = N[0], laag = N.at(-1), alom = N.length === GG.length, lim = Math.round(som('lim') / N.length / 100) * 100, veel = Math.round(top.s) > Math.round(laag.s) && top.s >= 1;
  return `${nat ? 'Regen, ook boven,' : 'Sneeuw'} ${duur(Math.min(...N.map(x => x.van)), Math.max(...N.map(x => x.tot)), van)}${alom ? nat ? '' : veel ? `. Het meest ${BIJ(top.g)}: ${cm(top.s)}` : `, overal ${cm(top.s)}` : `, ${BIJ(...N.map(x => x.g))}${nat ? '' : `: ${cm(top.s)}`}`}${!nat && lim >= Z.ZICHT.dal ? `. Onder ${String(lim).replace(/(\d)(\d{3})/, '$1.$2')} m regent het` : ''}`;
}
const buiBij = o => buiZin(o.G.g, Math.min(EIND - 15, Math.max(480, o.t0 ?? S.now.min)));      // vanaf dat je er bent
// Hoe ligt de sneeuw? Altijd als inschatting gezegd, tenzij jij het doorgaf
const hoogte = m => `${String(m).replace(/^(\d)(\d{3})$/, '$1.$2')} m`, KORT = { ...Sn.WOORD, strak: 'strak', nat: 'nat' };
const ligt2 = (s, W, w = '') => s.grens ? `boven${W === KORT ? '' : ` ongeveer ${hoogte(s.grens)}`} ${w}${W[s.boven]}. Lager ${W[s.onder]}` : s.ook ? `${w}wisselend: ${W[s.k]}, of ${W[s.ook]}` : w + W[s.k];
const sneeuwTekst = (s, dan) => `${s.jij != null ? `Volgens jou om ${hm(s.jij)}: ${ligt2(s, Sn.WOORD)}` : up(ligt2(s, Sn.WOORD, 'waarschijnlijk '))}${s.k === 'vers' && s.vers >= 1 ? ` (${cm(s.vers)} in 24 uur)` : ''}${dan && s.jij == null && ![s.boven, s.onder, s.ook].includes(dan.k) ? `. Vanaf ongeveer ${hm(dan.t)} vooral ${Sn.WOORD[dan.k]}` : ''}`;
function bultZin(o) { const b = o.sneeuw?.bult >= .25 ? 0 : o.dan?.bult; return b == null ? '' : b ? `Vanaf ongeveer ${hm(b)} kans op bulten` : 'Kans op bulten op de steilere pistes'; }
function waaromSneeuw(G) {
  const D = reeksNu(), nu = middernacht() + S.now.min * 6e4, w = D && Sn.oorzaak(D, snP, G.g, G.ele, nu); if (!w) return ''; const H = hoogte(Math.round(G.ele / 50) * 50);
  return `Gemeten weer op ongeveer ${H}, tot ${at(new Date(Math.min(nu, D.gemeten)).toISOString())}. In ${w.dagen} dagen ${cm(w.sneeuw > 20 ? Math.round(w.sneeuw / 10) * 10 : w.sneeuw)} sneeuw${w.regen >= 1 ? `, en ${Math.round(w.regen)} mm regen in de laatste 3 dagen` : ''}. ${w.dooi ? `De laatste 24 uur ${w.dooi} uur boven nul, tot ${graad(w.max)}. ` : 'De laatste 24 uur vroor het. '}${!w.dooi || !w.vorst ? '' : w.min <= -.5 ? `Daarna vroor het tot ${graad(w.min)}. ` : 'Daarna was de lucht zo droog dat natte sneeuw ook net boven nul aanvriest. '}${w.sneeuw < Sn.SNEEUW.dun ? 'Weinig natuursneeuw: je skiet vooral op oude sneeuw of kunstsneeuw, die wordt sneller hard en glad.' : 'De bovenlaag is vooral natuursneeuw.'}`;
}
function redenen(o, alles) {                                                                          // alleen wat hier en nu telt, en nooit iets wat de app niet weet
  const r = [], [i, t, k] = zonZin(o), F = (a, b, c) => r.push(feit(a, b, 1, c)), bult = bultZin(o);      // volgorde: sneeuw, zicht, zon. Dat koos de gebruiker
  if (o.sneeuw) F('sneeuw', sneeuwTekst(o.sneeuw, o.dan?.om)); if (bult) F('bult', bult);
  const bui = buiBij(o), zicht = zichtZin(o); if (zicht) F('oog', zicht); if (bui) F(bui.startsWith('Regen') ? 'regen' : 'wolk', bui);
  if (!zicht && o.neer >= B.WEEG.sneeuwt) F('sneeuw', o.nat ? 'Regen of natte sneeuw verwacht' : o.bos == null ? 'Sneeuwval verwacht' : o.bos >= .5 ? 'Sneeuwval verwacht. Veel pistes langs bos: daar zie je meer' : 'Sneeuwval verwacht en weinig bos: kans op slecht zicht');
  F(i, t, k);
  const kou = o.voelt != null && o.voelt <= -10 ? `voelt als ongeveer ${graad(o.voelt)}` : '';
  if (o.stoot >= B.WEEG.hard && o.luw != null) F('wind', `${o.luw >= .55 ? 'Grotendeels uit de wind' : o.luw <= .3 ? 'Vol in de wind' : 'Deels uit de wind'}${kou ? ', ' + kou : ''}`); else if (kou) F('wind', up(kou));
  const weg = alles && o.r ? o.r.pad.filter(e => e.t === 'l' && !e.back && C.queue(S.net, e.i, ctx(), S.now.min).level > 1).map(e => e.i) : [];
  if (weg.length) F('rij', `Onderweg grote kans op een rij: ${liftNm(weg)}`); else if (alles && o.rij.length) F('rij', `Grote kans op een rij: ${liftNm(o.rij)}`);
  if (o.weet < .7) F('vraag', 'Van een deel van de pistes weet ik niet of ze open zijn');
  return r.join('');
}
function kort(o) {                                                                             // één regel: zon als die er is, en anders wat het verschil maakt
  const z = zonZin(o); if (z[0] !== 'wolk' || o.mist) return z; const w = o.stoot >= B.WEEG.hard && o.luw != null ? o.luw >= .55 ? 'grotendeels uit de wind' : o.luw <= .3 ? 'vol in de wind' : 'deels uit de wind' : '';
  const r = [o.neer >= B.WEEG.sneeuwt ? o.nat ? 'regen of natte sneeuw' : o.bos >= .5 ? 'sneeuwval, veel bos' : 'sneeuwval' : o.nevel >= .5 && o.mist == null ? 'waarschijnlijk in de wolken' : o.wolk == null || o.wolk > .8 ? 'bewolkt' : 'veel wolken, af en toe zon', w, o.voelt != null && o.voelt <= -10 ? `voelt als ${graad(o.voelt)}` : ''].filter(Boolean); return [r[0].startsWith('sneeuw') ? 'sneeuw' : 'wolk', up(r.join(', '))];
}
const hemel = o => !o || o.geo == null && o.wolk == null ? 'onbekend' : o.mist ? 'mist' : o.neer >= B.WEEG.sneeuwt ? 'sneeuw' : o.mist == null && o.nevel >= .5 ? 'mist' : o.wolk == null ? 'onbekend' : o.wolk > .8 ? 'wolk' : o.geo < .15 ? 'schaduw' : o.wolk > .4 ? 'half' : 'zon';   // de kleur bovenaan volgt wat we weten
const held = (k, html) => `<header class="held ${k}">${html}<svg class="berg" aria-hidden="true"><use href="#i-berg"/></svg></header>`;
function staven(G, c, van, klein) {                                                            // zon per half uur. Gestreept: de wolken zijn niet bekend. Leeg: voorbij, en hoe het was weet de app niet
  const U = B.zonUren(S.net, G, c); if (U.some(u => u[1] == null)) return '';
  return `<div class="zb${klein ? ' klein' : ''}${U.some(u => u[2] && u[0] + 30 > van) ? ' gok' : ''}" role="img" aria-label="Zon per half uur, van 9 tot 16 uur">${U.map(([t, z, gok]) => `<i${t + 30 <= van ? ' class="oud"' : ''} style="--h:${gok && t + 30 <= van ? 0 : Math.round(z * 100)}%"></i>`).join('')}</div>${klein ? '' : '<div class="uur" aria-hidden="true"><span>9</span><span>10</span><span>11</span><span>12</span><span>13</span><span>14</span><span>15</span></div>'}`;
}
const weerVan = () => at(new Date(S.wxAt).toISOString()) + (S.wxMet ? ' (MET Norway)' : '');
const herkomst = o => camera() ? '' : `<p class="bron">${o.wolk == null ? 'Gestreept: zon bij een heldere lucht' : S.now.live ? 'Volgens het weerbericht' : ''}</p>`;
const onbekend = o => [!o.sneeuw && 'hoe de sneeuw ligt', o.wolk == null && 'wolken', o.stoot == null || o.wind == null || o.luw == null ? 'waar het waait' : '', o.mist == null && o.nevel == null && 'mist'].filter(Boolean);
function weerRegels(metBui = true) {                                                             // sneeuw, wind en kou voor de rest van de dag, op 1.800 m
  const r = [], U = []; for (let t = S.now.live ? S.now.min : 540; t < 960; t += 60) { const w = voorspeld(1800, t, S.now.day); if (w) U.push({ ...w, t }); } if (!U.length) return r;
  const dik = U.reduce((a, w) => a + (w.T <= 1 ? w.P : 0), 0), nat = U.reduce((a, w) => a + (w.T > 1 ? w.P : 0), 0), st = U.reduce((a, w) => w.wind > a.wind ? w : a), kou = Math.min(...U.map(w => w.T)), dag = S.now.live ? 'Vandaag nog' : 'Overdag';
  const begin = U.findIndex(w => w.P >= B.WEEG.sneeuwt), pas = begin > 0 ? `, vanaf ongeveer ${hm(Math.floor(U[begin].t / 60) * 60)}` : '';
  const bui = buiRegel(); if (bui != null) { if (bui && metBui) r.push(feit(bui.startsWith('Regen') ? 'regen' : 'sneeuw', bui, 1)); }                 // GeoSphere weet het per gebied. Zwijgt die, dan het gewone weerbericht
  else if (dik >= 2) r.push(feit('sneeuw', `${dag} ongeveer ${Math.round(dik)} cm sneeuw verwacht${pas}`, 1)); else if (nat >= 1) r.push(feit('wolk', `${dag} regen verwacht, ook hoog`, 1));
  if (st.wind >= B.WEEG.hard) r.push(feit('wind', `Windstoten tot ${Math.round(st.wind / 5) * 5} km/u${st.van != null ? ` uit het ${B.streek(st.van)}` : ''}${st.wind >= B.WEEG.dicht ? '. Hoge liften gaan dan weleens dicht' : ''}`, 1, st.wind >= B.WEEG.dicht ? 'let' : ''));
  if (kou <= -10 && !S.now.live) r.push(feit('wind', `Het wordt ${graad(kou)} op 1.800 m`, 1)); return r;
}
const AF = { dicht: 'dicht', weg: 'niet te bereiken', laat: 'te laat vandaag', terug: 'geen weg terug' };
const afZin = a => a.length ? `<p class="mut af">Valt af: ${a.map(x => `${KANT(x.G.g)} (${AF[x.waarom]})`).join(', ')}.</p>` : '';
const rijtje = (o, n, c) => `<button data-gebied="${n}"><span class="wat"><b>${up(KANT(o.G.g))}</b><span>${o.sneeuw ? `${up(ligt2(o.sneeuw, KORT))}. ` : ''}${o.sneeuw && kort(o)[0] === 'zon' && !(o.wolk > .8) ? '' : up(kort(o)[1].replace('Vooral z', 'Z').replace(' bij een heldere lucht', ''))}</span></span>${o.wolk > .8 ? '' : staven(o.G, c, S.now.min, 1)}<span>${o.hier ? 'ook hier' : `${Math.round(o.r.min)} min`}</span></button>`;
function waarBlok(start, kop, h0, nb) {
  GG ??= B.maakGebieden(S.net); const c = gebCtx(), { goed, af, blijf } = B.waarheen(S.net, GG, [start], S.now.min, c, S.focus); advies = goed; const o = goed[0], tussen = h0 + nb(!o || !buiBij(o));   // sneeuwt het in het gebied van het advies, dan staat dat daar al
  if (!o) return `${held('onbekend', kop)}${tussen}<div class="blok"><p>${af.every(x => x.waarom === 'dicht') ? `Volgens de liftstand van ${toen() || 'nu'} is alles dicht.` : 'Ik vind geen gebied waar je nu nog goed naartoe kunt.'}</p></div>`;
  const wn = onbekend(o).filter(x => x !== 'mist' || o.wolk > .8), later = o.hier && S.now.live ? B.straks(S.net, GG, [start], S.now.min, c, S.focus, o) : null, erna = later && `Vanaf ongeveer ${hm(later.t)} beter: <b>${KANT(later.o.G.g)}</b>${later.o.r.min > B.WEEG.hier ? `, ${Math.round(later.o.r.min)} min` : ''}`, h = o.hier ? S.now.live ? 'Blijf hier: ' : 'Hier: ' : '';
  return `${held(hemel(o), `${kop}<div class="doel"><p class="kicker">${o.hier ? blijf && goed.length > 1 ? 'Elders is het niet duidelijk beter' : 'Dit komende uur' : `${Math.round(o.r.min)} min hiervandaan, zonder rijen`}</p><h2>${o.hier ? h + KANT(o.G.g) : 'Naar ' + (o.G.g === 2 || o.G.g === 3 ? 'de ' : '') + KANT(o.G.g)}</h2>
    ${o.wolk > .8 ? '' : staven(o.G, c, S.now.min)}<ul class="f">${redenen(o)}${erna ? feit('klok', erna, 1) : ''}${wn.length ? feit('vraag', `Weet ik niet: ${enz(wn)}`, 1, 'stil') : ''}</ul>${herkomst(o)}<div class="rij${o.hier ? '' : ' vast'}">${o.hier ? '' : `<button class="hoofd" data-doel="${o.G.g}">Deze kant op</button>`}<button data-gebied="0">Waarom?</button></div></div>`)}${tussen}
    ${goed.length > 1 ? `<h2 class="kopje">Andere kanten</h2><div class="lijst gebieden">${goed.slice(1, 3).map((x, n) => rijtje(x, n + 1, c)).join('')}</div>` : ''}${afZin(af)}`;
}
function gebiedSheet(n) {
  const o = advies[n], G = o.G, l = G.liften.filter(i => S.st.lift[i] === 'open').length, vs = toen(), niet = [...onbekend(o), ...(o.mist && verderop(o) ? ['of het hier ook mistig is'] : []), 'hoe lang de rijen zijn', ...(o.sneeuw ? ['hoe de sneeuw er echt bij ligt'] : [])], x = camera(), cam = x && o.mist != null;
  sheet(esc(up(KANT(G.g))), `<div class="blok"><p class="mut">${o.hier ? 'Dit komende uur' : `Rond ${hm(o.t0)}, en het uur daarna`}</p><ul class="f">${redenen(o, true)}</ul></div>
    <div class="blok"><dl>${o.sneeuw ? `<dt>Waarom deze sneeuw</dt><dd>${waaromSneeuw(G)} Hoe hij ligt, is daaruit geschat.</dd>` : ''}<dt>Bekend</dt><dd>${vs ? `${l} van de ${G.liften.length} liften ${vers() ? 'open' : 'waren open'}, stand van ${vs}.` : 'Geen liftstand.'}${cam ? ` Webcam bij Flying Mozart 2, ${hm(x.m)}: ${BERG[x.weer].toLowerCase()}.` : ''}</dd><dt>Verwacht</dt><dd>${o.wolk != null || o.T != null ? `Weerbericht van ${weerVan()}${o.T != null ? `: ${graad(o.T)}${o.stoot != null ? `, windstoten ${Math.round(o.stoot)} km/u` : ''}` : ''}. ` : ''}Zon en schaduw komen uit de zonnestand en de bergen. ${o.luw != null && o.stoot >= B.WEEG.hard ? 'Of het er uit de wind ligt, is berekend met de vorm van de bergen. ' : ''}Kans op een rij is een inschatting.</dd><dt>Weet ik niet</dt><dd>${up(enz(niet))}.</dd></dl></div>
    ${o.r && !o.hier ? `<div class="blok"><h2>Zo kom je er</h2>${stepList(C.steps(S.net, o.r.pad))}<div class="rij vast"><button class="hoofd" data-doel="${G.g}">Deze kant op</button><button data-weg-kaart>${ic('kaart')}Kaart</button></div></div>` : ''}`, b => { const k = b.querySelector('[data-weg-kaart]'); if (k) k.onclick = () => opKaart({ kop: 'Naar ' + KANT(G.g), min: o.r.min, p: o.r.pad }); });
}
function doelBlok(start, kop, tussen) {                                                                    // onderweg: alleen de volgende stap
  GG ??= B.maakGebieden(S.net); const c = gebCtx(), G = GG[S.doel], r = B.reis(S.net, [start], G, c); if (!r || r.min <= B.WEEG.hier) { S.doel = null; return ''; }
  const o = { ...B.beoordeel(S.net, G, S.now.min + r.min, c, S.focus), r, zonT: B.zonTot(S.net, G, S.now.min + r.min, c), dan: B.omslag(S.net, G, S.now.min + r.min, c) }, st = C.steps(S.net, r.pad), k = st.findIndex(s => s.t === 'l'), nu = k < 0 ? st : st.slice(0, k + 1); advies = [o]; weg = { kop: 'Naar ' + KANT(G.g), min: r.min, p: r.pad };
  return `${held(hemel(o), `${kop}<div class="doel"><p class="kicker">Op weg naar ${KANT(G.g)}, nog ${Math.round(r.min)} min</p><h2>Eerst dit</h2>${stepList(nu)}<div class="rij vast"><button data-gebied="0">Hele route</button><button data-wegkaart>${ic('kaart')}Kaart</button></div></div>`)}${tussen}
    <h2 class="kopje">Als je er bent</h2><ul class="f nu">${redenen(o)}</ul>
    <div class="lijst">${k < 0 ? '' : `<button data-lift="${st[k].i}">${ic('lift')}Ik zit in ${esc(st[k].nm)}${ic('verder')}</button>`}<button data-geendoel>${ic('sluit')}Toch ergens anders heen${ic('verder')}</button></div>`;
}
let weg = null;
function dagBlok() {                                                                          // zonder plek: waar begin je vanaf je slaapplek, en waar is het later op de dag beter?
  GG ??= B.maakGebieden(S.net); const c = gebCtx(), T = S.now.live ? S.now.min : 0, r = weerRegels(), min = o => Math.max(1, Math.round(o.r.min));
  const M = [T < 600 && ['Ochtend', 600, Math.max(510, T)], T >= 600 && ['Nu', T], T < 750 && ['Middag', 840, Math.max(600, T)]].filter(Boolean), D = B.dag(S.net, GG, home(), M, c, S.focus);
  const rij = D.map(({ nm, o, ook, vanaf }) => {
    const [i, z, k] = kort(o), blijf = vanaf === o.G, bij = o.r.min <= B.WEEG.hier, ver = ook && ook.r.min > B.WEEG.hier, van = vanaf ? `Vanaf ${vanaf.g === 2 || vanaf.g === 3 ? 'de ' : ''}${KANT(vanaf.g)} ongeveer` : 'Ongeveer';
    const reis = blijf || bij && !ver ? '' : bij ? `${up(KANT(ook.G.g))}: ongeveer ${min(ook)} min reizen, zonder rijen` : `${van} ${min(o)}${ook && min(ook) !== min(o) ? ` of ${min(ook)}` : ''} min reizen, zonder rijen`;
    return `<li><b>${nm}${vanaf ? '' : `, vanaf ${esc(S.base)}`}</b><div><strong>${blijf ? `Nog steeds ${KANT(o.G.g)}` : up(KANT(o.G.g))}${ook ? ` of ${KANT(ook.G.g)}` : ''}</strong>${o.sneeuw ? `<span>${ic('sneeuw')}${sneeuwTekst(o.sneeuw)}</span>` : ''}${B.zichtVan(o) ? `<span>${ic('oog')}${zichtZin(o)}</span>` : ''}<span>${ic(i, k)}${z}</span>${reis ? `<span class="mut">${ic('klok')}${reis}</span>` : ''}</div></li>`; });
  const heeft = !!voorspeld(1800, 720, S.now.day) || !!voorspeld(1800, S.now.min, S.now.day);
  return held(heeft ? hemel(D[0]?.o) : 'onbekend', `<p class="kicker">${S.now.live ? 'Vandaag' : up(dag())} in het kort</p>${rij.length ? `<ul class="uren">${rij.join('')}</ul>` : `<p>Volgens de liftstand van ${toen() || 'nu'} vind ik geen open gebied dat je haalt.</p>`}${r.length ? `<ul class="f">${r.join('')}</ul>` : ''}${heeft ? S.wxMet ? '<p class="bron">Weer van MET Norway. Windstoten en gevallen sneeuw weet ik nu niet.</p>' : '' : `<p class="bron">Geen weerbericht. ${camera() ? 'Alleen de webcam en de schaduw van de bergen tellen mee, niet de sneeuw of wind.' : 'Dit is alleen de zon en de schaduw van de bergen, niet de wolken, sneeuw of wind.'}</p>`}`);
}

// ---------- tab Nu ----------
let shown = [];
function renderNu() {
  const el = $('nu'), net = S.net, oud = toen() && draait() && !vers();
  const extra = !S.now.live ? meld(['De liften zijn nu dicht.', `Ze draaien van 08:30 tot ${hm(S.tijd.close)}. Dit is een vooruitblik voor ${dag()} 10:00${toen() ? `, met de liftstand van ${toen()}` : ''}.`], 'maan', 'kalm') : oud ? meld([`De liftstand is van ${toen()}.`, 'Let op de borden.'], 'let', 'kalm') : '';
  if (!S.loc) {
    const first = net.lifts.map((l, i) => i).filter(i => home().includes(net.lifts[i].s[0]) && net.lifts[i].ty !== 'sleep');
    el.innerHTML = `${dagBlok()}${extra}${nuBlok(false)}<h1>${VRAAG()}</h1><p class="mut">Dan zeg ik waar het beter is, en of dat nog zo is als je er bent.</p>
      <div class="rij vast"><button class="${S.now.live ? 'hoofd' : ''}" data-gps>${ic('plek')}${S.gps === 'zoekt' ? 'Locatie zoeken…' : 'Gebruik mijn locatie'}</button></div>${gpsNote()}
      <h3 class="kopje">Of tik je lift aan</h3><div class="lijst">${(S.near.length ? S.near : first).map(liftRij).join('')}<button data-kies>${ic('meer')}Andere lift${ic('verder')}</button></div>
      <div class="lijst"><button data-tab="meer">${ic('huis')}Je slaapt in ${esc(S.base)}<span>Wijzig</span></button>${navigator.standalone === false ? `<button data-zetop>${ic('deel')}Zet op je beginscherm${ic('verder')}</button>` : ''}</div>${standLine()}`;
    return;
  }
  const L = S.loc, start = C.startOf(net, L), c = ctx(), T = S.now.min;
  const where = L.kind === 'lift' ? [S.now.live ? 'Je zit in' : 'Vanaf', net.lifts[L.i].nm] : L.kind === 'piste' ? ['Je bent op piste', `${net.trails[L.i].no} ${naam(net.trails[L.i])}`] : ['Je bent bij', L.nm];
  const om = L.om == null ? '' : ` om ${hm(L.om)}`, sure = watch != null ? '<p class="mut">Je plek zoeken…</p>' : ['geen', 'geweigerd', 'ver'].includes(S.gps) ? gpsNote() : L.manual ? '' : L.sure ? `<p class="mut">Herkend met gps${om}</p>` : `<p class="mut">Gps${om}, niet zeker. Klopt het niet? Tik je lift aan:</p>`;
  const kop = `<div class="kop"><div><p class="mut">${where[0]}</p><h1>${esc(where[1])}</h1>${sure}</div><div class="knopjes"><button data-gps aria-label="Zoek mijn plek met gps" aria-busy="${watch != null}">${ic('plek')}</button><button data-kies>Wijzig</button></div></div>`; let h = extra;
  if (!L.manual && !L.sure) h = `<div class="rij">${S.near.filter(i => !(L.kind === 'lift' && i === L.i)).slice(0, 3).map(liftBtn).join('')}</div>` + h;
  const nb = bui => nuBlok(true, !!S.run || S.doel != null, bui);
  if (S.doel != null && !S.run) { const w = homePath(start), d = doelBlok(start, kop, (w && w.late - T < C.RULES.warn && needsLift(start) ? meld(getGoing(w), 'klok') : '') + h); if (d) { el.innerHTML = d + nb() + standLine(); return; } }
  if (S.run) {
    const o = S.run;
    h = held(hemel(B.toestand(net, (GG ??= B.maakGebieden(net))[B.gebiedVan(net, net.trails[o.path?.find(e => e.t === 'p')?.i ?? 0])], T, gebCtx())), `${kop}<p class="kicker">Je afdaling, ongeveer ${Math.max(1, Math.round(o.min))} min</p><h2>${esc(title(o))}</h2>${stepList(o.steps)}<div class="rij vast"><button data-kaart="-1">${ic('kaart')}Op de kaart</button><button data-anders>Toch anders</button></div>`) + h + nb() + `<h2 class="vraag">Welke lift pak je daarna?</h2><div class="lijst">${o.lifts.map(l => liftRij(l.i)).join('')}<button data-kies>${ic('meer')}Andere lift${ic('verder')}</button></div>`;
    el.innerHTML = h + standLine(); return;
  }
  const way = homePath(start), stuck = !way, hurry = !stuck && way.late - T < C.RULES.warn && needsLift(start);
  if (stuck) h += meld(noWay(start));
  else if (hurry) h += T <= way.late - 10 ? `<div class="lijst"><button data-terug>${ic('klok', 'let')}Uiterlijk ${hm(way.late)} richting ${esc(S.base)}${ic('verder')}</button></div>` : meld(getGoing(way), 'klok');
  h = hurry && T > way.late - 10 ? held('onbekend', kop + h) + nuBlok() : waarBlok(start, kop, h, nb);
  h += tikBlok();
  h += '<h2 class="kopje">Kies zelf je volgende afdaling</h2>';
  shown = C.rank(net, C.descents(net, start, c), S.focus);
  const n = S.more ? shown.length : 3, A = advies[0], zin = o => o.snow ? sneeuwTekst(o.snow) + (o.snow.bult >= .25) : '', zelfde = !!A?.hier && !!A.sneeuw && shown.slice(0, n).every(o => zin(o) === sneeuwTekst(A.sneeuw) + (A.sneeuw.bult >= .25) && o.w?.cloud > .8);
  h += shown.slice(0, n).map((o, i) => `<article class="kaartje"><div class="nrs"><span>${o.steps.filter(s => s.t === 'p').slice(0, 6).map(badge).join('')}</span><h2>${esc(title(o))}</h2></div><p class="mut">${maten(o)}<br>Naar ${esc(names(o.lifts.length > 3 ? [...o.lifts.slice(0, 2).map(l => net.lifts[l.i].nm), `nog ${o.lifts.length - 2} liften`] : o.lifts.map(l => net.lifts[l.i].nm)))}</p>
    <ul class="f">${facts(o, stuck, hurry, zelfde)}</ul><button class="neem" data-neem="${i}" aria-label="Neem ${esc(title(o))}">${ic('verder')}</button></article>`).join('');
  if (!shown.length) h += `<div class="kaartje"><p>${kleuren(false) ? `Met alleen ${kleuren(true)} vind ik vanaf hier` : 'Vanaf hier vind ik'} geen open afdaling naar een open lift. Kijk op de borden, of kies een andere lift.</p></div>`;
  const over = net.lifts.map((l, i) => i).filter(i => S.st.lift[i] !== 'closed' && (net.lifts[i].s[0] === start || net.lifts[i].both && net.lifts[i].s.at(-1) === start) && !(L.kind === 'lift' && L.i === i));
  const onder = [shown.length > 3 && `<button data-meer>${ic('meer')}${S.more ? 'Minder tonen' : `Alle ${shown.length} afdalingen`}${ic('verder')}</button>`, ...over.map(i => `<button data-lift="${i}" data-van="${start}">${ic('lift')}Overstappen: ${esc(net.lifts[i].nm)}${ic('verder')}</button>`), !stuck && !hurry && `<button data-terug>${ic('huis')}Route naar ${esc(S.base)}${ic('verder')}</button>`].filter(Boolean);
  if (onder.length) h += `<div class="lijst">${onder.join('')}</div>`;
  el.innerHTML = h + standLine();
}
// Met één tik zeggen hoe de sneeuw echt is. Dat gaat een paar uur voor op de schatting, bij de pistes naar deze lift toe. Blijft op de telefoon
const TIK = [['strak', 'Strak'], ['zacht', 'Zacht'], ['vers', 'Vers'], ['nat', 'Nat'], ['ijs', 'Hard, ijs'], ['bult', 'Bulten']];
function tikPlek() {
  const L = S.loc, net = S.net; if (!L) return null; GG ??= B.maakGebieden(net); const l = L.kind === 'lift' ? net.lifts[L.i] : null, H = (l ? l.s : L.kind === 'piste' ? [net.trails[L.i].a, net.trails[L.i].b] : [C.startOf(net, L)]).map(n => net.nodes[n][2]);
  const g = l ? net.trails.filter(t => t.b === l.s[0]).sort((a, b) => b.len - a.len).map(t => B.gebiedVan(net, t))[0] ?? GG.find(G => G.liften.includes(L.i))?.g : L.kind === 'piste' ? B.gebiedVan(net, net.trails[L.i]) : (() => { const n = net.nodes[C.startOf(net, L)]; return [...GG].sort((a, b) => afst(a.plek, n) - afst(b.plek, n))[0].g; })();
  const r = l || L.kind === 'piste' ? 50 : 200; return g == null ? null : { g, laag: Math.min(...H) - r, hoog: Math.max(...H) + r };
}
const zelfdeTik = (q, p) => q.dag === S.now.day && q.g === p.g && q.laag === p.laag && q.hoog === p.hoog && S.now.min - q.van < 60;      // binnen een uur op dezelfde plek verander je je antwoord, daarna is het een nieuwe
function tikBlok() {
  const p = S.now.live && tikPlek(); if (!p) return ''; const q = S.tik.findLast(x => zelfdeTik(x, p));
  return `<h2 class="kopje" id="echt">Hoe lag de sneeuw op je laatste piste?</h2><div class="keus tik" role="group" aria-labelledby="echt">${TIK.map(([k, n]) => `<button data-sneeuw="${k}" aria-pressed="${!!q && (k === 'bult' ? !!q.bult : q.k === k)}">${n}</button>`).join('')}</div>${q ? `<p class="mut">Genoteerd om ${hm(q.van)}, ${KANT(p.g)}. Gaat daar tot ${hm(q.tot)} voor op mijn schatting.</p>` : ''}`;
}
function tikAf(k) {
  const p = tikPlek(); if (!p) return; let q = S.tik.findLast(x => zelfdeTik(x, p)); if (!q) { const f = sneeuwNu(false), X = f ? S.net.trails.flatMap((t, i) => B.gebiedVan(S.net, t) === p.g ? f(i, S.now.min) ?? [] : []).filter(x => x.ele >= p.laag && x.ele <= p.hoog) : [], s = Sn.samen(X); S.tik.push(q = { ...p, dag: S.now.day, k: null, bult: null, schat: s && { k: s.k, bult: s.bult >= .25 } }); }
  if (k === 'bult') q.bult = q.bult ? null : 1; else q.k = q.k === k ? null : k; q.van = S.now.min; q.tot = Math.min(S.now.min + Sn.SNEEUW.tik, 1020); if (!q.k && !q.bult) S.tik.splice(S.tik.indexOf(q), 1); S.tik = S.tik.slice(-200); store.set('tikken', S.tik);
}
const tikTekst = () => S.tik.map(q => `${q.dag} ${hm(q.van)}, ${KANT(q.g)}, ${Math.round(q.laag)}\u2013${Math.round(q.hoog)} m: ${[q.k && Sn.WOORD[q.k], q.bult && 'bulten'].filter(Boolean).join(' en ')}. Schatting: ${q.schat ? Sn.WOORD[q.schat.k] + (q.schat.bult ? ' en bulten' : '') : 'geen'}`).join('\n');
// Wat nu telt, bovenaan: zon, dichte liften en drukte. Alleen wat de app echt weet.
const BERG = { zon: 'Zon op de berg', half: 'Zon en wolken op de berg', wolken: 'Bewolkt op de berg', mist: 'Mist of lage wolken op de berg' };
function nuBlok(weer = true, lucht = true, bui = true) {                                              // staat er al een advies bovenaan, dan staan de rijen daar
  if (!S.now.live) return ''; const r = [], x = camera(), w = weather(1800, S.now.min), o = x && oordeel(scheelt(x)), nm = a => { const b = a.map(i => esc(S.net.lifts[i].nm)); return b.length > 4 ? `${b.slice(0, 3).join(', ')} en nog ${b.length - 3}` : b.join(', '); };
  if (x && (lucht || !o?.startsWith('klopt'))) r.push(feit(x.weer === 'zon' || x.weer === 'half' ? 'zon' : 'wolk', `${BERG[x.weer]}${x.dalmist ? ', mist in het dal' : ''} <span class="mut">webcam ${hm(x.m)}</span>${o && !o.startsWith('klopt') ? `<br><span class="mut">${up(o)}</span>` : ''}`, 1, x.weer === 'half' ? 'half' : ''));
  else if (!x && w && lucht) r.push(feit(w.cloud > .6 ? 'wolk' : 'zon', `${LUCHT(w.cloud)}${waarZon(wolken(S.now.min))} <span class="mut">volgens het weerbericht</span>`, 1, w.cloud > .4 ? 'half' : ''));
  const A = S.net.lifts.map((l, i) => i), dicht = A.filter(i => S.st.lift[i] === 'closed' && (vers(S.net.lifts[i].k) || S.own.v[S.net.lifts[i].nm]));
  if (weer) r.push(...weerRegels(bui));
  if (dicht.length) r.push(feit('let', `Dicht: ${nm(dicht)}`, 1));
  return r.length ? `<ul class="f blok nu">${r.join('')}</ul>` : '';
}
const VRAAG = () => S.now.live ? 'In welke lift zit je?' : 'Vanaf welke lift?', merk = i => ({ closed: vers(S.net.lifts[i].k) ? 'dicht' : 'was dicht', unknown: 'onbekend' })[S.st.lift[i]] || '';   // alleen wat afwijkt krijgt een woord
const liftRij = i => `<button data-lift="${i}">${ic('lift')}${esc(S.net.lifts[i].nm)}${merk(i) ? `<span class="${S.st.lift[i] === 'closed' ? 'dicht' : ''}">${merk(i)}</span>` : ic('verder')}</button>`;
const liftBtn = i => `<button data-lift="${i}">${esc(S.net.lifts[i].nm)}${S.st.lift[i] === 'closed' ? ` (${merk(i)})` : ''}</button>`;
const gpsNote = () => S.gps === 'geweigerd' ? '<p class="mut">Je iPhone geeft de locatie niet door. Zet die aan bij Instellingen, Privacy, Locatievoorzieningen. Of tik je lift aan.</p>' : S.gps === 'geen' ? '<p class="mut">Geen gps-signaal gevonden. Probeer het zo nog eens, of tik je lift aan.</p>' : S.gps === 'ver' ? '<p class="mut">Je bent niet in het skigebied. Kies een lift om te proberen.</p>' : '';
function standLine() {
  const a = at(S.files[0]?.fetched_at), w = S.wxAt ? weerVan() : null;
  const lucht = weather(1350, S.now.min);
  return `<div class="stand"><p>${a ? `Liftstand van ${a}${S.err.status && S.files[0] !== S.of ? ', vernieuwen lukte niet' : ''}.` : S.err.status ? 'Liftstand niet geladen: ik weet niet wat open is.' : 'Liftstand laden…'} ${lucht?.T != null ? `Weer van ${w}: ${Math.round(lucht.cloud * 100)}% bewolkt.` : S.wx || S.err.weer ? camera() ? 'Geen weerbericht, wel de webcam.' : 'Geen weerbericht, dus de zon is zonder wolken gerekend.' : ''}</p><p id="laad">${S.load || (S.err.zon ? 'Zonkaart niet geladen, probeer het met wifi.' : '')}</p></div>`;
}
function pickLift(i, back) { gpsUit(); if (S.gps !== 'aan') S.gps = 'uit'; S.loc = { kind: 'lift', i, manual: Date.now(), sure: true, back }; S.dal = null; S.run = null; S.more = false; if (verder()) return render(); closeSheet(); show('nu'); window.scrollTo(0, 0); }
function pickDal(nm) { gpsUit(); if (S.gps !== 'aan') S.gps = 'uit'; S.loc = S.run = null; S.dal = { nm, l: C.dalLiften(S.net, nm) }; if (!verder()) closeSheet(); render(); }
const STAP = ['Tik in Safari op Deel, het vierkant met de pijl omhoog. Zie je dat niet? Tik dan eerst op de drie puntjes.', 'Kies <b>Zet op beginscherm</b>.', 'Open Pistewijs één keer vanaf je beginscherm terwijl je internet hebt. Daarna werkt hij ook zonder bereik.'];
const stappen = () => `<ol class="stap">${STAP.map(x => `<li><span>${x}</span></li>`).join('')}</ol>`;
function chooser() {
  const G = [['In de buurt', S.near], ['Alpendorf', []], ['Wagrain, Grafenberg', []], ['Flachau, Grießenkar', []], ['Flachauwinkl, Kleinarl', []]];
  S.net.lifts.forEach((l, i) => { const [la, lo] = S.net.nodes[l.s[0]]; G[la < 47.312 && lo > 13.31 ? 4 : lo < 13.2627 ? 1 : lo < 13.3125 && la < 47.332 ? 2 : 3][1].push(i); });
  sheet(VRAAG(), `${toen() && !vers() ? `<p class="mut">${nuDicht()} Wat achter een lift staat, is van ${toen()}.</p>` : ''}${S.loc || naPlek ? `<div class="rij vast"><button data-gps>${ic('plek')}Gebruik mijn locatie</button></div>` : ''}${naPlek ? `<h2 class="kopje">Nog in het dal</h2><div class="rij">${Object.keys(S.net.base).map(d => `<button data-dal="${esc(d)}">${esc(d)}</button>`).join('')}</div>` : ''}${G.filter(g => g[1].length).map(([n, a]) => `<h2 class="kopje">${n}</h2><div class="lijst">${a.map(liftRij).join('')}</div>`).join('')}`);
}
function homePath(start) {                                                                  // liever helemaal op ski's, en anders ook met een lift omlaag
  for (const af of [false, true]) { const P = C.paths(S.net, [start], { ...ctx(), af }, { cost: C.gentle(S.net) }), t = home().filter(b => P.D[b] < Infinity).sort((a, b) => P.D[a] - P.D[b])[0]; if (t != null) { const p = P.to(t); return { p, min: P.T[t], late: C.leaveBy(S.net, p, S.tijd), fast: C.leaveBy(S.net, p, { ...S.tijd, v: C.RULES.ski, wait: 0 }) }; } }
  return null;
}
// Welke liften op deze route stonden dit seizoen weleens dicht? Alleen wat LiftRadar zag.
function oftenShut(p, n) {
  const r = [...new Set(p.filter(e => e.t === 'l').map(e => e.i))].map(i => [S.net.lifts[i].nm, ...(S.hist[S.net.lifts[i].k] || [0, 1])]).filter(x => x[1]).sort((a, b) => b[1] / b[2] - a[1] / a[2]).slice(0, n);
  return r.length ? `Dit seizoen weleens dicht: ${esc(r.map(([nm, d, t]) => `${nm} (${d} van de ${t} dagen)`).join(', '))}.` : '';
}
function routeHome() {
  const start = S.loc ? C.startOf(S.net, S.loc) : null; if (start == null) return;
  const r = homePath(start); if (!r) return sheet(`Terug naar ${esc(S.base)}`, `<div class="blok"><p>${noWay(start).join('</p><p>')}</p></div>`);
  const p = r.p, st = C.steps(S.net, p), n = st.filter(s => s.t === 'l').length, dicht = oftenShut(p, 3);
  sheet(`Terug naar ${esc(S.base)}`, `<div class="blok"><p>Ongeveer ${Math.round(r.min)} min, ${n} ${n === 1 ? 'lift' : 'liften'}. Wachtrijen komen daar nog bij.</p>${p.some(e => e.af) ? "<p>Op ski's kun je er nu niet komen, daarom ga je een stuk met de lift omlaag.</p>" : ''}${n ? `<p>${S.now.min <= r.late ? `Uiterlijk om ${hm(r.late)} weg, gerekend` : `Je had om ${hm(r.late)} weg gemoeten, gerekend`} met rustig skiën en ${C.RULES.waitSafe} min per lift.</p>` : ''}${dicht ? `<p>${dicht}</p>` : ''}${p.some(e => e.t === 'p' && S.st.trail[e.i] === 'unknown') ? '<p>Van een stuk op deze route weet ik niet of het open is. Let op de borden.</p>' : ''}</div><div class="blok">${stepList(st)}<div class="rij vast"><button data-toon>${ic('kaart')}Op de kaart</button></div></div>`, b => b.querySelector('[data-toon]').onclick = () => opKaart({ kop: `Terug naar ${S.base}`, thuis: true }));
}

// ---------- tab Weer: per gebied en per uur ----------
const up = s => s[0].toUpperCase() + s.slice(1), UREN = [9, 10, 11, 12, 13, 14, 15];
function uurTeken(x) {                                                                       // één teken per uur: wat je het meest merkt
  if (!x) return ['', '', '']; if (x.neer >= Z.ZICHT.vlok) return x.nat ? ['regen', '', 'regen'] : ['sneeuw', '', 'sneeuw'];
  if (x.mist || x.mist == null && x.nevel >= .5) return ['mist', '', 'in de wolken']; if (x.wolk > .8) return ['wolk', '', 'bewolkt']; if (x.geo == null) return ['vraag', 'stil', 'onbekend'];
  return x.geo < .15 ? ['schaduw', '', 'bergschaduw'] : x.wolk == null ? ['zon', 'half', 'zon bij een heldere lucht'] : x.zon >= B.WEEG.vooral ? ['zon', '', 'zon'] : ['halfzon', '', 'deels zon'];
}
function weerRij(G, c) {
  const nu = S.now.live ? S.now.min : 0, X = UREN.map(h => (h + 1) * 60 <= nu ? null : B.toestand(S.net, G, Math.max(h * 60 + 30, nu), c)), bui = buiZin(G.g, beginNu(), true), V = [];
  X.forEach((x, i) => { const k = x ? B.zichtVan(x)?.k ?? 'weetniet' : 'oud', v = V.at(-1); v?.k === k ? v.n++ : V.push({ k, n: 1, van: UREN[i] }); });
  return `<section class="wr"><header><h2>${up(KANT(G.g))}</h2>${bui == null ? '' : `<span>${bui ? ic(bui.startsWith('Regen') ? 'regen' : 'sneeuw') + bui : Z.piek(luchtNu(), G.g, beginNu(), EIND) >= .05 ? 'Vrijwel droog' : 'Droog'}</span>`}</header>
    <ol class="wu">${X.map((x, i) => { const [n, k, t] = uurTeken(x); return `<li${x ? '' : ' class="oud"'}><span>${UREN[i]}</span>${n ? ic(n, k) : ''}${t ? `<span class="stem">${t}</span>` : ''}</li>`; }).join('')}</ol>
    <div class="wz" aria-label="Zicht">${V.map(v => `<i class="${v.k}" style="flex:${v.n}"${v.k === 'oud' ? ' aria-hidden="true"' : ''}>${v.k === 'oud' ? '' : v.k === 'weetniet' ? '?' : v.k + (v.n > 2 ? ' zicht' : '')}</i>`).join('')}</div></section>`;
}
function renderWeer() {
  GG ??= B.maakGebieden(S.net); const g = gebCtx(), c = { ...g, allow: {}, st: { trail: S.st.trail.map(() => 'open'), lift: S.st.lift } }, w = weather(1800, S.now.min), v = weather(900, S.now.min), L = S.lucht, r = weerRegels(), bui = buiRegel();   // het weer geldt voor het hele gebied, ook als een piste dicht is
  const gr = t => String(Math.round(t)).replace('-', '\u2212') + '°', cel = (a, b) => `<div><b>${a}</b><span>${b}</span></div>`, tijd = t => at(new Date(t).toISOString());
  const T = [['zon', '', 'zon'], ['halfzon', '', 'deels zon'], ['schaduw', '', 'bergschaduw'], ['wolk', '', 'bewolkt'], ['mist', '', 'in de wolken'], ['sneeuw', '', 'sneeuw'], ['regen', '', 'regen']];
  $('weer').innerHTML = `<h1>Weer</h1><p class="mut">${S.now.live ? `Vandaag vanaf ${hm(S.now.min)}` : `Vooruitblik voor ${dag()}`}</p>${bui === '' || r.length ? `<ul class="f nu">${bui === '' ? feit('sneeuw', `${S.now.live ? 'Vandaag geen' : 'Geen'} sneeuw of regen van betekenis verwacht`, 1, 'stil') : ''}${r.join('')}</ul>` : ''}
    <div class="weer">${GG.map(G => weerRij(G, c)).join('')}</div>
    <p class="tekens">${T.map(([n, k, t]) => `<span>${ic(n, k)}${t}</span>`).join('')}</p>
    <p class="mut">De balk is het zicht op de toppen${L?.uur || L?.kort ? '' : '. Zonder verwachting van GeoSphere weet ik dat nu niet'}. "Matig" kan ook vlak licht zijn: dichte bewolking zonder bos, dan zie je hobbels slecht.${luchtNu.mis && luchtNu() ? ' De webcam ziet nu iets anders dan voorspeld. Daarom staat er voor de komende uren een vraagteken.' : ''}</p>
    <h2 class="kopje">${S.now.live ? 'Nu' : 'Om 10:00'}</h2><div class="blok">${w && w.T != null ? `<div class="cijfers">${cel(gr(w.T), 'op 1.800 m')}${cel(gr(v.T), 'op 900 m')}${cel(Math.round(w.cloud * 100) + '%', 'bewolkt')}${w.wind != null ? cel(Math.round(w.wind) + ' km/u', 'windstoten') : ''}${w.fresh != null ? cel(Math.round(w.fresh) + ' cm', 'vers in 24 uur, ongeveer') : ''}</div>${S.wxMet ? '<p>Open-Meteo antwoordde niet, dus dit weerbericht komt van MET Norway. Windstoten en hoeveel sneeuw er al viel, staan daar niet in.</p>' : ''}` : '<p>Geen weerbericht beschikbaar.</p>'}${camUit()}${klopte()}<div class="rij vast"><button data-ververs>${ic('ververs')}Ververs nu</button><a class="knop" href="https://snow-space.panomax.com/flying-mozart" target="_blank" rel="noopener">Webcam</a></div></div>
    <div class="stand"><p>${L?.uur ? `Sneeuw en zicht: GeoSphere, opgehaald ${tijd(L.uurT)}.` : S.err.lucht ? 'Sneeuw en zicht: GeoSphere antwoordt niet.' : 'Sneeuw en zicht laden…'} ${S.wxAt ? `Zon, wolken en wind: weerbericht van ${weerVan()}.` : ''}</p></div>`;
}

// ---------- hutten, alleen op de kaart ----------
const SV = { tafel: 'aan tafel', beide: 'deels aan tafel, deels zelf halen', zelf: 'zelf halen' };
const NLD = { Mo: 'ma', Tu: 'di', We: 'wo', Th: 'do', Fr: 'vr', Sa: 'za', Su: 'zo', PH: 'feestdagen' }, MND = 'januari februari maart april mei juni juli augustus september oktober november december'.split(' ');
const euro = n => '€\u00a0' + n.toFixed(2).replace('.', ',');
const datum = d => { const [y, m, t] = d.split('-'); return [t && +t, m && MND[m - 1], y].filter(Boolean).join(' '); };                 // '2026-11' wordt november 2026
const DICHT = { hut: 'Vandaag dicht', osm: 'Vandaag dicht volgens OpenStreetMap' };
function hutZon(h, i, min) {                                                                // zon op het terras rond het moment dat je er bent. '' als de app het niet weet
  const tab = sunTable(S.now.day), w = weather(h.m, min, S.now.day, [h.lat, h.lon]); if (w?.cloud > .8) return 'Bewolkt'; if (!tab) return ''; const v = k => tab.huts[i * N + k], f = Math.round(frameAt(min)); let e = f;
  if (v(f)) { while (e + 1 < N && v(e + 1)) e++; return e >= N - 2 ? 'Tot het eind van de middag' : 'Tot ongeveer ' + hm(480 + (e + 1) * 30); } while (e < N && !v(e)) e++; return e < N ? 'Nu schaduw, zon vanaf ' + hm(480 + e * 30) : 'Schaduw';
}
const etenVan = h => [h.eten, h.ff && `${h.ff} van 100 punten in de Falstaff Hüttenguide 2025`, h.partner && 'Genusspartner van Ski amadé'];
// Waar de route begint. Weet de app geen lift of piste, dan beneden: het dal waar gps je zag of dat je koos, en anders waar je slaapt. De eerste stap is dan een lift
const dal = () => S.dal === false ? null : S.dal ?? { nm: S.base, l: C.dalLiften(S.net, S.base) };
function begin() {
  if (!S.loc) { const d = dal(); return d && { n: d.l.map(i => S.net.lifts[i].s[0]), voor: [] }; }
  const L = S.loc, l = L.kind === 'lift' && !L.back && S.net.lifts[L.i]; return { n: [C.startOf(S.net, L)], voor: l ? [S.net.out[l.s[0]].find(e => e.t === 'l' && e.i === L.i)] : [] };
}
const naar = i => { const b = begin(); return b && C.naarHut(S.net, b.n, ctx(), i, b.voor); };
const VANAF = () => { if (!S.loc) { const d = dal(); return d.nm ? `het dal in ${d.nm}` : `het dal bij ${S.net.lifts[d.l[0]].nm}`; } const L = S.loc, t = L.kind === 'piste' && S.net.trails[L.i]; return t ? `het eind van ${t.no ? `piste ${t.no}` : 'je piste'}` : L.kind === 'lift' ? `${S.net.lifts[L.i].nm} ${L.back ? 'beneden' : 'boven'}` : 'je plek'; };
const reisduur = m => `ongeveer ${Math.max(1, Math.round(m))} min`;
const letOp = p => [S.now.live && vers() ? '' : toen() ? `Volgens de liftstand van ${toen()}.` : 'Ik heb nog geen liftstand.', p.some(e => S.st[e.t === 'p' ? 'trail' : 'lift'][e.i] === 'unknown' && e.t !== 'w') ? 'Van een stuk weet ik niet of het open is. Let op de borden.' : ''].filter(Boolean).join(' ');
let naPlek = null;                                                                           // wat er opengaat zodra de app weet waar je bent
const plekKnoppen = () => `${S.dal === false ? '<p class="mut">Je bent niet bij een lift of piste die ik ken. Kies de lift die het dichtst bij je is.</p>' : S.gps === 'ver' ? '' : gpsNote()}<div class="rij vast"><button data-gps>${ic('plek')}Gebruik mijn locatie</button><button data-kies>${ic('lift')}Kies je lift</button></div>`;
const verder = () => { const f = naPlek; naPlek = null; if (f && $('blad').open) f(); return !!f; };
function hutSheet(i) {                                                                      // alleen wat bekend is, zonder oordeel van de app
  const h = S.net.huts[i], x = naar(i), oh = h.oh?.replace(/Mo|Tu|We|Th|Fr|Sa|Su|PH/g, d => NLD[d]);
  const rows = Object.entries({
    Open: [DICHT[C.hutClosed(h, S.now.day)], h.open || oh && oh + ' volgens OpenStreetMap'], Bediening: [SV[h.svc], h.svc && h.hoe], Eten: etenVan(h),
    Prijs: [h.prijs && `Wiener schnitzel ${euro(h.prijs)} op de menukaart van ${datum(h.kaart)}`], Muziek: [h.muz], Terras: [hutZon(h, i, S.now.min + (x?.min ?? 0))],
  }).map(([k, v]) => [k, v.filter(Boolean)]).filter(r => r[1].length);
  const laat = x && S.now.live && S.any[x.eind], terug = !x || !S.now.live ? '' : laat < 0 ? `Van daar kom je op ski's niet terug in ${S.base}.` : laat < S.now.min + x.min + 60 ? `Ga er uiterlijk om ${hm(laat)} weg voor de terugweg naar ${S.base}.` : '';      // een uur: gekozen
  const toe = DICHT[C.hutClosed(h, S.now.day)]; sheet(esc(h.nm), `<div class="blok">${toe ? `<p class="let">${toe}.</p>` : ''}${!begin() ? '<p>Als ik weet waar je bent, zoek ik de route.</p>' : !x ? `<p>Vanaf ${esc(VANAF())} vind ik geen open route op ski's.</p>` : `<p>${up(reisduur(x.min))} vanaf ${esc(VANAF())}, zonder wachtrijen.${x.st.length ? '' : S.loc ? ' Hij ligt vlak bij de lift.' : ' Hij ligt beneden, vlak bij de lift.'}</p>`}${terug ? `<p class="let">${esc(terug)}</p>` : ''}${x && letOp(x.p) ? `<p class="mut">${letOp(x.p)}</p>` : ''}
    <div class="rij vast"><button data-toon${x ? ' class="hoofd"' : ''}>${ic('kaart')}${x ? 'Toon de route' : 'Op de kaart'}</button><button data-eten>${ic('lunch')}Andere hut</button></div>${S.loc ? '' : `${begin() ? '<p class="mut" style="margin-top:16px">Ben je al op de berg? Dan reken ik vanaf daar.</p>' : ''}${plekKnoppen()}`}</div>
    ${x?.st.length ? `<h2 class="kopje">Hoe kom je er?</h2><div class="blok">${stepList(x.st)}</div>` : ''}
    <h2 class="kopje">Wat ik weet van de hut</h2><div class="blok"><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v.map(t => esc(up(t)) + '.').join(' ')}</dd>`).join('')}<dt>Hoogte</dt><dd>Ongeveer ${h.m} m${h.about ? ', plek bij benadering' : ''}.</dd></dl>${h.src ? `<p class="mut" style="margin-top:12px">Bron: ${esc(h.src.join(', '))}, bekeken op ${datum(S.net.gezien)}.</p>` : ''}${/^https?:/.test(h.web || '') ? `<div class="rij vast"><a class="knop" href="${esc(h.web)}" target="_blank" rel="noopener">Website van de hut</a></div>` : ''}</div>`,
    b => { naPlek = () => hutSheet(i); b.querySelector('[data-toon]').onclick = () => opKaart({ hut: i }); });
}
// ---- een restaurant zoeken: op naam, plaats of wat er te eten is. Op volgorde van reistijd, nooit op hoe goed het zou zijn
let vraagHut = '', alleHutten = false;
const kantVan = h => up(B.GEBIED[B.gebiedVan(S.net, S.net.trails[h.t[0]])].replace('Kant van ', ''));
const overHut = h => [kantVan(h), SV[h.svc], h.hoe, ...etenVan(h), h.muz && 'muziek ' + h.muz];
function hutLijst() {                                                                         // [nummer, route of null, vandaag dicht]
  const c = ctx(), van = begin(), R = van && new Map(C.lunch(S.net, van.n, c, { max: 600 }).map(r => [r.i, r.min]));
  return C.zoekHutten(S.net, vraagHut, overHut).map(i => ({ i, h: S.net.huts[i], min: R ? R.get(i) ?? null : null, dicht: !!C.hutClosed(S.net.huts[i], S.now.day) })).sort((a, b) => a.dicht - b.dicht || (a.min ?? 1e9) - (b.min ?? 1e9) || a.h.nm.localeCompare(b.h.nm));
}
function etenSheet() {
  const lijst = () => {
    const A = hutLijst(), T = vraagHut || alleHutten ? A : A.slice(0, 8), rij = ({ i, h, min, dicht }) => `<button data-hut="${i}"><span class="wat"><b>${esc(h.nm)}</b><span>${esc([kantVan(h), SV[h.svc]].filter(Boolean).join(', '))}${vraagHut && h.eten ? `<br>${esc(up(h.eten))}` : ''}</span></span>${dicht ? '<span class="dicht">Vandaag dicht</span>' : begin() ? `<span>${min == null ? 'geen open route' : `${Math.max(1, Math.round(min))} min`}</span>` : ic('verder')}</button>`;
    return A.length ? `${T.map(rij).join('')}${T.length < A.length ? `<button data-alle>${ic('meer')}Alle ${A.length} hutten</button>` : ''}` : `<p>Niets gevonden. Ik zoek op naam, plaats en wat ik van het eten weet. Dat laatste weet ik van ${S.net.huts.filter(h => !h.bar && h.eten).length} van de ${S.net.huts.filter(h => !h.bar).length} hutten.</p>`;
  };
  sheet('Waar wil je eten?', `<input id="zoek" type="search" value="${esc(vraagHut)}" placeholder="Naam, plaats of gerecht" aria-label="Zoek een hut" autocomplete="off" autocorrect="off" enterkeyhint="search">
    ${S.loc ? `<div class="van"><p class="mut">Dichtbij eerst, vanaf ${esc(VANAF())}, zonder wachtrijen.</p><button data-kies>Wijzig</button></div>` : `<p class="mut">${begin() ? `Dichtbij eerst, vanaf ${esc(VANAF())}, zonder wachtrijen. Ben je al op de berg?` : 'Als ik weet waar je bent, zie je hoe ver het is en hoe je er komt.'}</p>${plekKnoppen()}`}
    <div class="lijst" id="hutten">${lijst()}</div><div class="rij vast plak"><button data-hutkaart class="hoofd">${ic('kaart')}Toon op de kaart</button></div>`, b => {
    const z = b.querySelector('#zoek'), L = b.querySelector('#hutten'), k = b.querySelector('[data-hutkaart]'); naPlek = etenSheet;
    z.oninput = () => { vraagHut = z.value.trim(); L.innerHTML = lijst(); k.hidden = !hutLijst().length; }; z.onkeydown = e => { if (e.key === 'Enter') z.blur(); };
    L.onclick = e => { const q = e.target.closest('button'); if (q && 'alle' in q.dataset) { alleHutten = true; L.innerHTML = lijst(); } };
    k.onclick = () => { tocht = null; gezocht = new Set(hutLijst().map(x => x.i)); nieuwBeeld = true; closeSheet(); show('kaart'); };
  });
}

// ---------- tab Kaart ----------
let map = null, ren = null, relief = null, lines = [], liftL = [], hutL = [], rand = null, hlL = null, stapL = [], me = null, frame = 4, follow = true, pano = null, vorm = '', platen = []; const pics = {};
// Wat er op de kaart uitgelicht is. tocht: { p: het pad, kop, min, hut, st: de stappen, tot: waar de laatste piste ophoudt }. gezocht: de hutten die je zocht. Van het een of het ander, nooit allebei.
let tocht = null, gezocht = null, nieuwBeeld = false;
function opKaart(t) { tocht = t; gezocht = null; nieuwBeeld = true; closeSheet(); show('kaart'); }
function herzie() {                                                                           // een route naar een hut of naar huis rekent mee: andere plek of andere liftstand, dan een andere route
  if (!tocht) return; const t = tocht, van = S.loc ? C.startOf(S.net, S.loc) : null, b = begin(), k = [van, b?.n, S.loc?.i, S.st.lift, S.st.trail, S.now.day].join('|'); if (t.k === k) return; t.k = k;
  if (t.hut != null) { const h = S.net.huts[t.hut], x = naar(t.hut); Object.assign(t, { kop: h.nm, p: x?.p ?? [], st: x?.st ?? [], tot: x?.tot ?? null, min: x?.min ?? null, geen: !!b && !x }); }
  else if (t.thuis && van != null) { const x = homePath(van); Object.assign(t, { p: x?.p ?? [], min: x?.min ?? null, geen: !x }); }
  t.st = t.hut != null ? t.st : C.steps(S.net, t.p);
}
// De lijnen van een pad, in de richting waarin je gaat. k: 'k2' voor de kaart, 'g' voor 3D
const lijnVan = (e, k) => { const { trails, lifts, walks, nodes } = S.net, v = p => k === 'g' ? p : plek(p); if (e.t === 'p') { const g = trails[e.i][k]; return tocht.tot?.i === e.i && tocht.p.at(-1) === e ? g.slice(0, tocht.tot.j + 1) : g; } if (e.t === 'l') return e.back ? [...lifts[e.i][k]].reverse() : lifts[e.i][k]; const w = walks[e.i]; return [v(nodes[e.a ?? w.a].slice(0, 2)), v(nodes[e.b ?? w.b].slice(0, 2))]; };
const stapLijn = (s, k) => s.t === 'l' ? lijnVan({ t: 'l', i: s.i, back: s.back }, k) : s.t === 'p' ? s.ids.flatMap(i => lijnVan(tocht.p.find(e => e.t === 'p' && e.i === i), k)) : null;
const bijHut = k => { const h = S.net.huts[tocht?.hut]; return h ? k === 'g' ? [h.lat, h.lon] : plek([h.lat, h.lon]) : null; };
const stapNaam = (s, n) => `<b>${n + 1}</b>${s.t === 'p' ? esc(s.no || naam(s)) : s.t === 'l' ? ic('lift') + esc(s.nm) : 'lopen'}`;
// Onder de kaart: waar ga je heen, en welke liften en pistes neem je, op volgorde. In plaats van de tijdschuif, die komt terug als je hem sluit
function balk() {
  const e = $('balk'), t = tocht, k = $('kaart').classList; k.toggle('zonderklok', !!(t || gezocht)); k.toggle('tocht', !!t); e.hidden = !t && !gezocht; if (e.hidden) { e.dataset.k = ''; return; } stil(); let kop, zin, rij;
  if (t) {
    const h = S.net.huts[t.hut]; kop = `${h ? ic('lunch') : ''}${esc(t.kop)}`; zin = t.min != null ? `${up(reisduur(t.min))}${h || S.loc && t.thuis ? ` vanaf ${esc(VANAF())}` : ''}, zonder rijen. ${letOp(t.p)}` : t.geen ? `Vanaf ${esc(VANAF())} vind ik geen open route op ski's.` : `${kantVan(h)}, ongeveer ${h.m} m. Voor de route moet ik weten waar je bent.`; const toe = h && DICHT[C.hutClosed(h, S.now.day)]; if (toe) zin = `<b class="let">${toe}.</b> ${zin}`;
    rij = t.st.map((s, n) => `<button data-stap="${n}"><b>${n + 1}</b>${s.t === 'p' ? `${s.no ? badge(s) : esc(up(naam(s)))}<span>${km(s.len)}</span>` : s.t === 'l' ? `${ic('lift')}${esc(s.nm)}${s.af ? ' omlaag' : ''}` : `${ic('loop')}${s.len} m lopen`}</button>`).join('') + (h ? `<button data-hut="${t.hut}">${t.min == null && !t.geen ? 'Zoek de route' : 'Over de hut'}</button>` : '');
  } else {
    const A = hutLijst().filter(x => gezocht.has(x.i)); kop = `${ic('lunch')}${A.length} ${A.length === 1 ? 'hut' : 'hutten'}${vraagHut ? ` bij “${esc(vraagHut)}”` : ''}`; zin = `${begin() ? 'Dichtbij eerst. ' : ''}Tik op een hut voor de route. Van dichtbij zie je alle namen.`;
    rij = A.map(({ i, h, min }) => `<button data-hut="${i}">${esc(h.nm)}${min != null ? `<span>${Math.max(1, Math.round(min))} min</span>` : ''}</button>`).join('');
  }
  const html = `<small>© OpenStreetMap, ESA.</small><div class="bk"><div><h2>${kop}</h2><p>${zin}</p></div><button data-sluitweg aria-label="Sluiten">${ic('sluit')}</button></div>${rij ? `<div class="stappen">${rij}</div>` : ''}`; if (e.dataset.k !== html) { e.dataset.k = html; e.innerHTML = html; }
}
// Twee lagen: 'voor' is de getekende pistekaart (pano.js), 'boven' de zonkaart recht van boven. Tot de tekening klaar is zie je de kaart van boven.
const plek = p => vorm === 'voor' ? pano.plek(p) : p;
function vormen() {
  const v = S.laag === 'voor' && pano ? 'voor' : 'boven'; if (v === vorm) return false; vorm = v;
  S.net.trails.forEach((t, i) => { t.k2 = v === 'voor' ? t.g.map(plek) : t.g; lines[i].setLatLngs(t.k2); t.lab?.setLatLng(t.k2[t.k2.length >> 1]); });
  S.net.lifts.forEach((l, i) => { l.k2 = v === 'voor' ? pano.kabel(l.g, l.s.map(n => S.net.nodes[n])) : l.g; liftL[i].setLatLngs(l.k2); });
  hutL.forEach(([m, h, t, n]) => { const p = plek([h.lat, h.lon]); m.setLatLng(p); t.setLatLng(p); n.p = p; }); dorpL.forEach(([m, p]) => m.setLatLng(plek(p))); weerL.forEach(([m, p]) => m.setLatLng(plek(p)));
  if (relief) relief.remove(), relief = null; platen.forEach(x => x.remove()); platen = v === 'voor' ? [pano.beeld, pano.zon].map(c => L.svgOverlay(c, pano.bounds)) : []; [...platen].reverse().forEach(x => x.addTo(map).bringToBack());
  map.setMaxBounds(v === 'voor' ? L.latLngBounds(pano.bounds) : L.latLngBounds(BOUNDS).pad(.15)); $('map').classList.toggle('voor', v === 'voor'); thuis(); return true;
}
const opnieuw = () => { if (S.laag === 'drie') return drie && kijk3(); lijn(true); };             // na het wisselen van kaart weer naar je route of hutten
function thuis() { if (!S.loc) return naarG(null, false); const n = S.net.nodes[C.startOf(S.net, S.loc)]; map.setView(plek([n[0], n[1]]), 14, { animate: false }); }       // weet de app niet waar je bent, dan zie je het hele gebied
// ---- met één tik naar een ander gebied, op elke laag. In 3D van ver staan de gebieden al op de kaart
function naarG(G, animate = !matchMedia('(prefers-reduced-motion:reduce)').matches) {
  const b = L.latLngBounds((G ? G.p.map(i => S.net.trails[i]) : S.net.trails).flatMap(t => t.k2 ?? t.g)), w = $('map').clientWidth * .08, lt = L.point(w, 134), rb = L.point(G ? w + 40 : w, 24);      // bovenaan en rechts staan knoppen
  const z = Math.min(14.5, Math.max(G ? 13 : 11, map.getBoundsZoom(b, false, lt.add(rb)))), c = map.unproject(map.project(b.getCenter(), z).add(rb.subtract(lt).divideBy(2)), z);      // bij een gebied altijd dichtbij genoeg voor de liftnamen
  animate ? map.flyTo(c, z, { duration: .8 }) : map.setView(c, z, { animate: false });
}
const hier2 = () => { if (map.getZoom() < 12.9) return null; const c = map.getCenter(), d = GG.map(G => { const p = plek(G.plek); return map.distance(c, p); }), i = d.indexOf(Math.min(...d)); return GG[i].g; };
function gaBij() {                                                                            // de rij knoppen: waar ben je nu, en is hij nodig?
  const e = $('ga'), d3 = S.laag === 'drie'; GG ??= B.maakGebieden(S.net); if (!e.firstChild) e.innerHTML = `<button data-ga="heel" aria-label="Hele gebied">Alles</button>${[...GG].sort((a, b) => b.plek[1] - a.plek[1]).map(G => `<button data-ga="${G.g}">${up(B.GEBIED[G.g].replace('Kant van ', ''))}</button>`).join('')}`;      // van links naar rechts zoals op de pistekaart
  e.hidden = d3 && (!drie || drie.B.cam.d > ver3); if (e.hidden) return; const g = d3 ? kant3 : map ? hier2() : null; if (e.dataset.g === `${g}`) return; e.dataset.g = g;
  for (const b of e.children) { const x = b.dataset.ga === `${g}`; b.setAttribute('aria-current', x); if (x) e.scrollTo({ left: b.offsetLeft - (e.clientWidth - b.offsetWidth) / 2 }); }      // je gebied in het midden, dus de buren zijn altijd één tik weg
}
$('ga').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const g = b.dataset.ga === 'heel' ? null : +b.dataset.ga;
  if (S.laag !== 'drie') naarG(GG.find(G => G.g === g)); else if (drie) g == null ? drie.vlieg(drie.alles()) : drie.naarKant(g);
});
function naarStap(n) {                                                                         // tik op een stap: dat stuk van dichtbij
  const s = tocht?.st[n], g = s && stapLijn(s, S.laag === 'drie' ? 'g' : 'k2'); if (!g) return;
  if (S.laag === 'drie') drie?.naarRoute([g]); else { const o = { paddingTopLeft: [40, 92], paddingBottomRight: [70, 40], maxZoom: 15.5 }; matchMedia('(prefers-reduced-motion:reduce)').matches ? map.fitBounds(L.latLngBounds(g), { ...o, animate: false }) : map.flyToBounds(L.latLngBounds(g), { ...o, duration: .8 }); }
}
let dorpL = [], weerL = [];
const COL = { b: '#1c66c9', r: '#d3122a', z: '#111' }, GRIJS = '#4a5663';                  // dicht is grijs, ook bij liften: rood is een piste
const tip = () => { store.set('tik', 1); $('tip').hidden = true; };                          // wie één keer iets aantikte, weet het
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: false, preferCanvas: true, minZoom: 11, maxZoom: 17, zoomSnap: 0 }); thuis(); L.control.zoom({ position: 'bottomright', zoomInTitle: 'Dichterbij', zoomOutTitle: 'Verder weg' }).addTo(map);
  const z = () => { const k = map.getZoom(), c = $('map').classList; dikte(k); c.toggle('z13', k >= 13); c.toggle('z14', k >= 14); c.toggle('z15', k >= 15); }; map.on('zoomend', () => { z(); pijlen(); ruim(); }); map.on('moveend', () => { gaBij(); if (tocht) ruim(); });
  ren = L.canvas({ tolerance: 12 }); const best = {};                                    // alles op één tekenlaag: een tweede laag erbovenop vangt alle tikken af
  rand = L.polyline([], { renderer: ren, interactive: false, color: '#fff', opacity: .9 }).addTo(map);      // witte rand om de pistes, zodat ze loskomen van het bos
  S.net.trails.forEach((t, i) => { lines[i] = L.polyline(t.g, { renderer: ren, color: COL[t.d], weight: 4 }).on('click', () => { tip(); pisteSheet(i); }).addTo(map); const k = t.no + t.d; if (t.no && (!best[k] || best[k].len < t.len)) best[k] = t; });
  S.net.lifts.forEach((l, i) => { liftL[i] = L.polyline(l.g, { renderer: ren, weight: 3 }).on('click', () => { tip(); liftSheet(i); }).addTo(map); });
  for (const t of Object.values(best)) t.lab = L.marker(t.g[t.g.length >> 1], { interactive: false, icon: L.divIcon({ className: 'lab p', html: `<span style="background:${COL[t.d]};--k:${COL[t.d]}">${esc(t.no)}</span>` }) }).addTo(map);
  S.net.huts.forEach((h, i) => { if (!h.bar) hutL.push([L.circleMarker([h.lat, h.lon], { renderer: ren, radius: 10, color: '#111', weight: 1.5, fillColor: '#fff', fillOpacity: 1 }).on('click', () => { tip(); hutSheet(i); }).addTo(map), h, L.marker([h.lat, h.lon], { interactive: false, zIndexOffset: -500, icon: L.divIcon({ className: 'hutje', html: ic('lunch') }) }).addTo(map), { lab: L.marker([h.lat, h.lon], { interactive: false, icon: L.divIcon({ className: 'lab hutnaam', html: `<span>${esc(h.nm)}</span>` }) }).addTo(map) }, i]); });
  dorpL = Object.entries(S.net.base).map(([nm, a]) => { const p = [0, 1].map(k => a.reduce((s, n) => s + S.net.nodes[n][k], 0) / a.length); return [L.marker(p, { interactive: false, icon: L.divIcon({ className: 'lab dorp', html: `<span>${esc(nm)}</span>` }) }).addTo(map), p]; });
  weerL = (GG ??= B.maakGebieden(S.net)).map(G => [L.marker(G.plek, { interactive: false, icon: L.divIcon({ className: 'lab lucht', html: '<span hidden></span>' }) }).addTo(map), G.plek]);
  S.net.lifts.forEach((l, i) => { const a = l.g[0], b = l.g.at(-1); l.lab = L.marker([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], { interactive: false, icon: L.divIcon({ className: 'lab lift', html: `<span>${esc(l.nm)}</span>` }) }).addTo(map); }); z();
}
// Namen mogen niet over elkaar heen vallen: schuif ze langs hun lijn, en past het nergens, verberg ze dan. Volgorde: jouw lift, de andere liften, de nummers. Wat open is, gaat voor.
function ruim() {
  const k = map.getZoom(), H = [], bij = n => map.latLngToContainerPoint(n.p), punt = ({ x, y }) => ({ x, y });
  for (const [m, , t, n, i] of hutL) {                                                      // staan hutten op elkaar, dan één teken. Vanaf zoom 16 zie je ze los. Bij een route staat alleen je eigen hut er
    n.vrij = !tocht && (gezocht ? gezocht.has(i) : k >= 14) && !H.some(q => bij(q).distanceTo(bij(n)) < 19); if (n.vrij) H.push(n); if (!n.vrij) m.remove(); else if (!map.hasLayer(m)) m.addTo(map);
    for (const e of [t.getElement(), n.lab.getElement()?.firstChild]) if (e) e.style.visibility = n.vrij ? '' : 'hidden';
  }
  const vol = H.map(n => ({ ...punt(bij(n)), w: 10, h: 9, n })), eerst = gezocht ? H : [], op = (x, f) => x.p ? x.p : x.s ? [0, 1].map(k => x.k2[0][k] + (x.k2.at(-1)[k] - x.k2[0][k]) * f) : x.k2[Math.round((x.k2.length - 1) * f)];
  const { lifts, trails } = S.net, hier = S.loc?.kind === 'lift' ? lifts[S.loc.i] : null, na = (a, st) => { const d = new Map(a.map((x, i) => [x, +(st[i] === 'closed')])); return (p, q) => d.get(p) - d.get(q); }, nL = na(lifts, S.st.lift);      // wat dicht is, komt na wat open is
  stapNamen(vol); for (const x of [...eerst, ...hier ? [hier] : [], ...[...weerL, ...dorpL].map(([lab, p]) => ({ lab, p: plek(p) })), ...lifts.filter(l => l !== hier).sort((a, b) => nL(a, b) || b.min - a.min), ...[...trails].sort(na(trails, S.st.trail)), ...gezocht ? [] : H]) {
    const e = x.lab?.getElement()?.firstChild; if (!e?.offsetWidth) continue;
    const w = e.offsetWidth / 2 + 2, h = e.offsetHeight / 2 + 2, dy = x.vrij ? 21 : 0, p = f => map.latLngToContainerPoint(op(x, f)).add([0, dy]);
    const zoek = hut => [.5, .35, .65, .2, .8, .42, .58, .28, .72].find(f => { const { x: a, y: b } = p(f); return !vol.some(q => (hut || !q.n) && q.n !== x && Math.abs(a - q.x) < w + q.w && Math.abs(b - q.y) < h + q.h); }), f = zoek(true) ?? (x.vrij || gezocht ? undefined : zoek(false));      // een lift of nummer schuift voor een hut opzij als dat kan. Een hutnaam valt nooit over een andere hut
    e.style.visibility = f ? '' : 'hidden'; if (f) { x.lab.setLatLng(op(x, f)); vol.push({ ...punt(p(f)), w, h }); }
  }
}
function dikte(k) {                                                                            // van ver dunne lijnen en geen hutten, van dichtbij dikke: dan blijft het rustig
  const w = k < 13 ? 2.5 : k < 14 ? 4 : k < 15 ? 5.5 : 7; rand.setStyle({ weight: w + (k < 13 ? 1.5 : 3.5) }); lines.forEach((l, i) => l.setStyle({ weight: S.st.trail[i] === 'closed' ? Math.max(2, w * .55) : w })); liftL.forEach((l, i) => l.setStyle({ weight: S.st.lift[i] === 'closed' ? 2 : Math.min(3, w) }));
}
function renderMap() {
  if (S.laag === 'drie' && !kan3d()) S.laag = 'voor'; const in3d = S.laag === 'drie'; for (const b of document.querySelectorAll('[data-laag]')) { b.setAttribute('aria-pressed', b.dataset.laag === S.laag); if (b.dataset.laag === 'drie') b.hidden = !kan3d(); }
  $('map').hidden = in3d; $('map3d').hidden = !in3d; $('kaart').classList.toggle('drie', in3d); $('uur').step = in3d ? 'any' : 1; if (!in3d) { drie?.uit(); if (morgen3) { morgen3 = false; follow = true; } frame = Math.round(frame); $('uur').value = frame; } $('tip').textContent = in3d ? 'Schuif met één vinger, zoom en draai met twee' : 'Tik op een piste, lift of hut'; $('tip').hidden = !!store.get(in3d ? 'tik3' : 'tik', 0);
  herzie(); balk(); gaBij(); if (in3d) return render3();
  if (!map) initMap(); map.invalidateSize(); $('map').classList.toggle('tocht', !!tocht); $('map').classList.toggle('gezocht', !!gezocht); vormen();
  const toe = i => S.st.trail[i] === 'closed', flets = tocht?.p.length ? .3 : 1; dikte(map.getZoom()); rand.setStyle({ opacity: flets * .9 }).setLatLngs(S.net.trails.filter((t, i) => !toe(i)).map(t => t.k2));      // wat dicht is, staat er dun en grijs bij: open pistes springen eruit
  S.net.trails.forEach((t, i) => { const x = toe(i); lines[i].setStyle({ opacity: flets, color: x ? GRIJS : COL[t.d], dashArray: x ? '4 7' : null }); t.lab?.getElement()?.classList.toggle('dicht', x); });
  S.net.lifts.forEach((l, i) => { const s = S.st.lift[i]; liftL[i].setStyle({ opacity: flets, color: s === 'closed' ? GRIJS : s === 'open' ? '#111' : '#69707a', dashArray: s === 'open' ? null : s === 'closed' ? '4 7' : '6 7' }); const c = l.lab.getElement()?.classList; c?.toggle('dicht', s === 'closed'); c?.toggle('hier', S.loc?.kind === 'lift' && S.loc.i === i); });
  lijn(nieuwBeeld); nieuwBeeld = false;
  const p = mijnPlek(); if (!p && me) { me.remove(); me = null; } if (p) { me ??= L.circleMarker([p.lat, p.lon], { renderer: ren, interactive: false, radius: 10, color: '#fff', weight: 3, fillColor: '#0a7d3b', fillOpacity: 1 }).addTo(map); me.setLatLng(plek([p.lat, p.lon])).bringToFront(); }
  return zonOp();
}
let doelL = null, pijlL = null;
const dist2 = (q, p) => Math.abs(q.x - p.x) >= q.w || Math.abs(q.y - p.y) >= q.h;              // ligt de naam niet op de hut zelf?
function stapNamen(vol) {                                                                     // bij elke stap een nummer op de lijn, en het pistenummer of de lift ernaast als dat past zonder de route te bedekken
  const hut = tocht?.hut != null && map.latLngToContainerPoint(bijHut('k2')); if (hut) vol.push({ ...hut, w: 9, h: 9 }); if (!stapL.length && !hut) return; const vak = $('map').getBoundingClientRect(), baan = [], in_ = (a, W) => W.some(q => Math.abs(a.x - q.x) < a.w + q.w && Math.abs(a.y - q.y) < a.h + q.h), M = map.getSize(), P = p => map.latLngToContainerPoint(p);
  for (const e of [$('lagen'), $('plek'), $('map').querySelector('.leaflet-bar')]) { const q = e?.getBoundingClientRect(); if (q?.width) vol.push({ x: q.left - vak.left + q.width / 2, y: q.top - vak.top + q.height / 2, w: q.width / 2, h: q.height / 2 }); }
  for (const { px } of stapL.map(x => (x.px = x.k2.map(P), x))) for (let j = 1; j < px.length; j++) { const a = px[j - 1], b = px[j], n = Math.ceil(a.distanceTo(b) / 9) || 1; for (let i = 0; i <= n; i++) baan.push({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n, w: 7, h: 7 }); }
  for (const x of stapL) {
    const L = [0]; x.px.forEach((q, j) => { if (j) L.push(L[j - 1] + q.distanceTo(x.px[j - 1])); }); const tot = L.at(-1), op = f => { const d = tot * f, j = Math.max(1, L.findIndex(v => v >= d)), t = (d - L[j - 1]) / (L[j] - L[j - 1] || 1), a = x.px[j - 1], b = x.px[Math.min(j, x.px.length - 1)]; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: 11, h: 11 }; };
    x.dot = [.5, .4, .6, .3, .7, .2, .8, .1, .9].map(op).find(q => !in_(q, vol)); const e = x.lab.getElement(); if (!e) continue; e.style.visibility = x.dot ? '' : 'hidden'; if (x.dot) { vol.push(x.dot); x.lab.setLatLng(map.containerPointToLatLng([x.dot.x, x.dot.y])); }
  }
  const E = hut && doelL?.getElement()?.firstChild; if (E) {                                  // de naam van je hut: naast de route, en in beeld ook als hij aan de rand ligt
    const w = E.offsetWidth / 2 + 3, h = E.offsetHeight / 2 + 3, erin = hut.x > 0 && hut.x < M.x, K = [0, 12, 24, 38, 54].flatMap(r => [[0, -13 - h - r], [0, 13 + h + r], [12 + w + r, 0], [-12 - w - r, 0]]).map(([dx, dy]) => { const x = erin ? Math.max(w + 4, Math.min(M.x - w - 4, hut.x + dx)) : hut.x + dx; return { x, y: hut.y + dy, w, h }; }), mag = q => dist2(q, hut) && !in_(q, vol), q = K.find(q => mag(q) && !in_(q, baan)) ?? K.find(mag) ?? K[0];
    E.style.left = q.x - hut.x + 'px'; E.style.top = q.y - hut.y + 'px'; vol.push(q);
  }
  for (const x of stapL) {
    const e = x.lab.getElement()?.lastChild; if (!e) continue; const w = e.offsetWidth / 2 + 1, h = e.offsetHeight / 2 + 1, a = 10 + w, b = 11 + h, q = x.dot && w > 1 && [[a, 0], [-a, 0], [0, -b], [0, b], [a, -h], [-a, -h], [a, h], [-a, h], [a, -b], [-a, -b], [a, b], [-a, b]].map(([dx, dy]) => ({ x: x.dot.x + dx, y: x.dot.y + dy, w, h, dx, dy })).find(q => !in_(q, vol) && !in_(q, baan) && (q.x > w && q.x < M.x - w || x.dot.x < 0 || x.dot.x > M.x));
    e.style.visibility = q ? '' : 'hidden'; if (q) { e.style.left = q.dx + 'px'; e.style.top = q.dy + 'px'; vol.push(q); }
  }
}
function lijn(inBeeld) {                                                                      // je route: een gele band met in het midden de kleur van de piste, zwart voor een lift. Pijlen wijzen de kant op, nummers de volgorde
  hlL?.remove(); hlL = doelL = pijlL = null; stapL = []; const vak = b => map.fitBounds(b, { paddingTopLeft: [30, 92], paddingBottomRight: [64, 34], maxZoom: 15.5, animate: false });
  if (!tocht) { ruim(); if (inBeeld && gezocht?.size) vak(L.latLngBounds([...gezocht].map(i => plek([S.net.huts[i].lat, S.net.huts[i].lon]))).pad(.02)); return; }
  const vast = { renderer: ren, interactive: false }; let vorig = null; const G = tocht.p.map(e => { const l = lijnVan(e, 'k2'), m = vorig && e.t !== 'w' ? [vorig, ...l] : l; vorig = l.at(-1); return [e, m]; }), g = G.reduce((a, [e, l], j) => { if (e.t === 'w') return a; if (!j || G[j - 1][0].t === 'w') a.push([...l]); else a.at(-1).push(...l); return a; }, []), h = bijHut('k2'), eind = G.at(-1)?.[1].at(-1), los = [...G.filter(([e]) => e.t === 'w').map(x => x[1]), ...h && eind ? [[eind, h]] : []], kleur = f => G.filter(([e]) => f(e)).map(x => x[1]);
  const pil = (k, html, p, o = {}) => L.marker(p, { interactive: false, ...o, icon: L.divIcon({ className: k, html, iconSize: [0, 0] }) });      // zonder maat zet Leaflet hem 6 punten ernaast
  hlL = L.featureGroup([L.polyline(g, { ...vast, color: '#111', weight: 16 }), L.polyline(los, { ...vast, color: '#111', weight: 4, dashArray: '1 8' }), L.polyline(g, { ...vast, color: '#ffc72c', weight: 12 }), ...'brz'.split('').map(d => L.polyline(kleur(e => e.t === 'p' && S.net.trails[e.i].d === d), { ...vast, color: COL[d], weight: 5 })), L.polyline(kleur(e => e.t === 'l'), { ...vast, color: '#111', weight: 4 }), pijlL = L.polyline([], { ...vast, color: '#fff', weight: 2.5 })]).addTo(map);
  if (g.length) hlL.addLayer(L.circleMarker(g[0][0], { ...vast, radius: 8, color: '#111', weight: 3, fillColor: '#fff', fillOpacity: 1 }));
  if (h) { hlL.addLayer(L.circleMarker(h, { ...vast, radius: 7, color: '#fff', weight: 2.5, fillColor: '#111', fillOpacity: 1 })); hlL.addLayer(doelL = pil('lab doelhut', `<span>${ic('lunch')}${esc(tocht.kop)}</span>`, h, { interactive: true, zIndexOffset: 900 }).on('click', () => hutSheet(tocht.hut))); }
  tocht.st.forEach((s, n) => { const k2 = stapLijn(s, 'k2'); if (!k2) return; const lab = pil('lab stip', `<span>${n + 1}</span><span class="${s.t}"${s.t === 'p' ? ` style="background:${COL[s.d]}"` : ''}>${s.t === 'p' ? esc(s.no || naam(s)) : ic('lift') + esc(s.nm)}</span>`, k2[k2.length >> 1], { zIndexOffset: 800 }); hlL.addLayer(lab); stapL.push({ lab, k2 }); });
  if (inBeeld) { if (g.length || h) vak(L.latLngBounds([...g.flat(), ...h ? [h] : []])); } pijlen(); ruim();
}
function pijlen() {                                                                           // om de zoveel punten op je scherm een pijltje in de richting waarin je gaat
  if (!pijlL) return; const uit = [], P = p => map.latLngToLayerPoint(p), T = (x, y) => map.layerPointToLatLng([x, y]); let over = 26;
  for (const e of tocht.p) { if (e.t === 'w') continue; const g = lijnVan(e, 'k2').map(P); for (let j = 1; j < g.length; j++) { const a = g[j - 1], b = g[j], l = a.distanceTo(b); if (!l) continue; const x = (b.x - a.x) / l, y = (b.y - a.y) / l; for (; over <= l; over += 52) { const m = [a.x + x * over, a.y + y * over]; uit.push([T(m[0] - x * 5 - y * 4.5, m[1] - y * 5 + x * 4.5), T(m[0] + x * 1, m[1] + y * 1), T(m[0] - x * 5 + y * 4.5, m[1] - y * 5 - x * 4.5)]); } over -= l; } }
  pijlL.setLatLngs(uit);
}
// Op de kaart: een teken bij elk gebied waar het dan sneeuwt, regent of waar de toppen in de wolken zitten. Geeft de zin voor onder de kaart terug.
function buiKaart(min, zicht = true) {
  const c = gebCtx(), X = GG.map(G => B.toestand(S.net, G, min, { ...c, allow: {}, st: { trail: S.st.trail.map(() => 'open') } })), oud = S.now.live && min < S.now.min - 30, k = X.map(x => { const n = uurTeken(x)[0]; return !oud && ['sneeuw', 'regen', 'mist'].includes(n) ? n : ''; });
  if (map && k.join() !== buiKaart.k) { buiKaart.k = k.join(); weerL.forEach(([m], i) => { const e = m.getElement()?.firstChild; if (e) { e.hidden = !k[i]; e.innerHTML = k[i] ? ic(k[i]) : ''; } }); ruim(); }
  if (oud || !c.lucht) return ''; const waar = f => { const a = GG.filter((G, i) => f(X[i], k[i])).map(G => G.g); return a.length === GG.length ? 'overal' : BIJ(...a); }, s = waar((x, n) => n === 'sneeuw'), n = waar((x, n) => n === 'regen'), z = zicht && waar(x => B.zichtVan(x)?.k === 'slecht'); const top = X.every(x => { const v = B.zichtVan(x); return v?.k !== 'slecht' || v.door === 'nevel'; }) ? ' op de toppen' : '';
  return s && s === z ? `. Sneeuw en slecht zicht ${s}` : `${s ? `. Sneeuw ${s}` : ''}${n ? `. Regen ${n}` : ''}${z ? `. Slecht zicht${top} ${z}` : ''}`;
}
let bouw = null, belicht = '';
async function zonOp() {                                                                      // de kaart kleuren voor het halve uur van de schuif
  const in3d = S.laag === 'drie'; if (follow) { frame = in3d ? stap3(frameAt(S.now.min)) : Math.round(frameAt(S.now.min)); $('uur').value = frame; } $('klok').textContent = hm(Math.round(480 + frame * 30)); $('wanneer').textContent = morgen3 ? 'Morgen' : S.now.live ? 'Vandaag' : up(dag()); $('morgen').hidden = !in3d || !S.now.live; $('morgen').textContent = morgen3 ? 'Vandaag' : 'Morgen'; $('nuknop').hidden = follow; $('nuknop').textContent = S.now.live ? 'Nu' : hm(S.now.min); if (in3d) return weer3(); const w = wolken(480 + frame * 30); $('lucht').textContent = luchtTekst(480 + frame * 30) + buiKaart(480 + frame * 30);
  await needTerrain(); if (!S.terrain.dem || S.tab !== 'kaart') return;
  if (S.laag === 'voor') {
    if (!pano) { bouw ??= new Pano(S.terrain).build(S.net).then(p => { pano = p; }, () => { bouw = null; S.laag = 'boven'; }); await bouw; if (S.tab !== 'kaart') return; }
    if (vormen()) { renderMap(); opnieuw(); return; }
    if (vorm === 'voor') { const k = S.now.day + frame + w.sleutel; if (k !== belicht) { belicht = k; pano.belicht(S.now.day, frame, w.op); } return; }
  }
  const k = S.now.day + frame + w.sleutel; pics[k] ??= S.terrain.paint(S.now.day, frame, w.op);
  relief ? relief.setUrl(pics[k]) : relief = L.imageOverlay(pics[k], BOUNDS).addTo(map).bringToBack();
}
// ---------- de bergen in 3D (kaart3d.js) ----------
// Draai om een berg heen en schuif met de tijd: zon en schaduw, wolken op hun hoogte, sneeuw waar en wanneer die valt. Dezelfde gegevens als de rest van de app, dus ook dezelfde gaten.
let ver3 = 0, drieJob = null, kant3 = null, tekens3 = [], stand3 = ''; const stap3 = f => Math.round(f * 6) / 6;       // de schuif loopt hier per 5 minuten
let kan = null; const kan3d = () => { if (kan == null) try { const g = document.createElement('canvas').getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); kan = !!g; } catch { kan = false; } return kan; };
const el = (k, html) => { const e = document.createElement('div'); e.className = k; e.innerHTML = html; return e; };
function namen3() {
  const N = [], best = {}, mid = g => g[g.length >> 1], hut = (h, o) => N.push({ p: [h.lat, h.lon], op: 14, tot: 2600, el: el('lab hutnaam', `<span>${ic('lunch')}${esc(h.nm)}</span>`), ...o }), opHut = tocht?.hut ?? null; drie.hutten = gezocht ?? (opHut != null ? new Set([opHut]) : null);
  if (opHut != null) hut(S.net.huts[opHut], { op: 30, tot: 1e9, doel: true, el: el('lab doelhut', `<span>${ic('lunch')}${esc(S.net.huts[opHut].nm)}</span>`) });
  tocht?.st.forEach((s, n) => { const g = stapLijn(s, 'g'); if (g) N.push({ p: s.t === 'l' ? [0, 1].map(k => (g[0][k] + g.at(-1)[k]) / 2) : mid(g), op: s.t === 'l' ? 16 : 5, wijk: [0, 26, -26, 52, -52, 78, -78], el: el(`lab stap ${s.t === 'p' ? 'p' : 'lift'}`, `<span${s.t === 'p' ? ` style="background:${COL[s.d]}"` : ''}>${stapNaam(s, n)}</span>`) }); });
  if (gezocht) for (const x of hutLijst()) if (gezocht.has(x.i)) hut(x.h, { tot: 1e9 });
  tekens3 = GG.map(G => { const e = el('kant', `<button data-kant="${G.g}"><span class="t"></span>${up(KANT(G.g))}</button>`); N.push({ p: G.plek, op: 120, kant: G.g, van: ver3, el: e }); return e.querySelector('.t'); });
  for (const [nm, a] of Object.entries(S.net.base)) N.push({ p: [0, 1].map(k => a.reduce((s, n) => s + S.net.nodes[n][k], 0) / a.length), op: 40, tot: 9000, el: el('lab dorp', `<span>${esc(nm)}</span>`) });
  if (tocht?.p.length) return drie.zetNamen(N);                                              // bij een route alleen de namen die je onderweg nodig hebt
  S.net.lifts.forEach((l, i) => { const a = l.g[0], b = l.g.at(-1); N.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], op: 16, tot: 8500, lift: i, el: el('lab lift', `<span>${esc(l.nm)}</span>`) }); });
  S.net.trails.forEach(t => { const k = t.no + t.d; if (t.no && (!best[k] || best[k].len < t.len)) best[k] = t; }); for (const t of Object.values(best)) N.push({ p: mid(t.g), op: 3, tot: 7500, piste: S.net.trails.indexOf(t), el: el('lab p', `<span style="background:${COL[t.d]};--k:${COL[t.d]}">${esc(t.no)}</span>`) });
  const top = new Set(C.begin(S.net)), gezet = []; S.net.trails.forEach((t, i) => {            // van dichtbij: waar begint een piste, en welk nummer heeft dit stuk?
    const k = t.no + t.d, erbij = (p, s, tot) => { if (gezet.some(q => q[0] === s + k && afst(q[1], p) < .15)) return; gezet.push([s + k, p]); N.push({ p, op: 3, tot, piste: i, ...s && { wijk: [0, 25, -25, 50, -50] }, el: el('lab p', `<span style="background:${COL[t.d]};--k:${COL[t.d]}">${s}${esc(t.no)}</span>`) }); };
    if (top.has(i)) erbij(t.g[0], 'Start ', 1600); if (t.no && best[k] !== t && t.len > 250) erbij(mid(t.g), '', 2400);
  });
  if (!gezocht) S.net.huts.forEach((h, i) => { if (!h.bar && i !== opHut) hut(h); });
  drie.zetNamen(N);
}
const bouw3 = () => drieJob ??= (async () => {
  GG ??= B.maakGebieden(S.net); await needTerrain(); if (!S.terrain.dem) throw Error('hoogtes'); const { Kaart3D, DICHTBIJ } = await import('./kaart3d.js'); ver3 = DICHTBIJ; $('map3d').querySelectorAll('canvas,.namen').forEach(e => e.remove());
  const k = new Kaart3D($('map3d'), { net: S.net, terrain: S.terrain, kanten: GG, tik: x => { ({ piste: pisteSheet, lift: liftSheet, hut: hutSheet })[x.soort](x.i); }, keek: g => { kant3 = g; zin3(); gaBij(); } }); await k.start(); drie = k; naam3 = stand3 = '';
  k.kompas = (h, s) => { $('roos').setAttribute('transform', `rotate(${(-h * 180 / Math.PI).toFixed(1)})`); $('zonroos').setAttribute('transform', `rotate(${(s.az * 180 / Math.PI).toFixed(1)})`); $('zonroos').style.display = s.alt > 0 ? '' : 'none'; const ver = k.B.cam.d > DICHTBIJ; if ($('ga').hidden !== ver) gaBij(); if (!ver && !$('tip').hidden) { $('tip').hidden = true; store.set('tik3', 1); } };
  k.bezet = () => { const r = $('map3d').getBoundingClientRect(); return ['lagen', 'plek', 'tip', 'ga', 'eten', 'knop3'].map(i => $(i).getBoundingClientRect()).filter(q => q.width).map(q => [q.left - r.left + q.width / 2, q.top - r.top + q.height / 2, q.width / 2 + 3, q.height / 2 + 3]); };      // daar staan knoppen, dus geen namen
  k.kwijt = () => { if (Date.now() - gebouwd < 1e4) { kan = false; S.err.drie = 1; } if (!document.hidden && S.tab === 'kaart' && S.laag === 'drie') renderMap(); }; const gebouwd = Date.now();      // de telefoon gooide de tekening weg: opnieuw. Gebeurt dat meteen weer, dan kan hij het niet aan en komt de pistekaart terug
  if (param.has('test')) k.vastScherp = true; return k;
})().catch(e => { drieJob = null; drie = null; throw e; });
function kijk3(ms) { const h = bijHut('g'), g = tocht ? [...tocht.p.map(e => lijnVan(e, 'g')), ...h ? [[h]] : []] : []; tocht?.p.length ? drie.naarRoute(g) : gezocht?.size < 30 ? drie.naarRoute([[...gezocht].map(i => [S.net.huts[i].lat, S.net.huts[i].lon])]) : h ? drie.naar(h, 1100, ms) : !gezocht && S.loc ? drie.naar(S.net.nodes[C.startOf(S.net, S.loc)], 3400, ms) : drie.vlieg(drie.alles(), ms); }
let naam3 = '';
async function render3() {
  if (drie?.weg) { drie = drieJob = null; } const eerst = !drie, nieuw = nieuwBeeld; nieuwBeeld = false;     // weg: de telefoon gooide de tekening weg, bijvoorbeeld op de achtergrond
  $('laad3').hidden = !eerst; if (eerst) $('laad3').textContent = '3D laden…'; zonOp();
  if (eerst) try { await bouw3(); } catch (e) { $('laad3').textContent = e.message === 'hoogtes' ? 'De hoogtes van de bergen laden lukt nu niet. Probeer het zo nog eens, met internet.' : '3D lukt niet op deze telefoon. De pistekaart werkt wel.'; return; }
  if (S.laag !== 'drie' || S.tab !== 'kaart') return; $('laad3').hidden = true;
  const T = tocht, P = new Set(T?.p.filter(e => e.t === 'p').map(e => e.i)), Q = new Set(T?.p.filter(e => e.t === 'l').map(e => e.i)), nk = `${T?.hut}|${T?.p.map(e => e.t + e.i)}|${gezocht && [...gezocht]}`, k = [T?.tot?.i, S.st.trail, S.st.lift, [...P], [...Q], S.net.lifts.map(l => +vers(l.k)), S.loc?.kind === 'lift' && S.loc.i].join('|');
  if (nk !== naam3) { naam3 = nk; namen3(); stand3 = ''; }
  if (k !== stand3) { stand3 = k; drie.B.stand({ dicht: i => S.st.trail[i] === 'closed', kies: (i, s) => P.has(i) && !(T.tot?.i === i && s > T.tot.len), lift: i => S.st.lift[i], kiesLift: i => Q.has(i), draait: i => S.st.lift[i] === 'open' && vers(S.net.lifts[i].k) }); for (const n of drie.namen) if (n.piste != null) n.el.classList.toggle('dicht', S.st.trail[n.piste] === 'closed'); else if (n.lift != null) { n.el.classList.toggle('dicht', S.st.lift[n.lift] === 'closed'); n.el.classList.toggle('hier', S.loc?.kind === 'lift' && S.loc.i === n.lift); } const weg = n => n.piste != null && S.st.trail[n.piste] === 'closed'; drie.namen.sort((a, b) => weg(a) - weg(b)); }      // stoeltjes bewegen alleen als de lift volgens de stand van vandaag open is
  const p = mijnPlek(); if (p) drie.zetMij([p.lat, p.lon]); else { drie.ik?.remove(); drie.ik = null; } if (!$('blad').open) drie.open(); if (eerst || nieuw) kijk3(eerst ? 0 : undefined); weer3(); loadLadder().then(n => { if (n) weer3(); });
}
let nu3 = null, morgen3 = false;                                                             // morgen3: op de 3D-kaart naar morgen kijken. Dan rekent alles zoals 's avonds: een vooruitblik, zonder webcam
const metDag = f => { if (!morgen3) return f(); const echt = S.now; S.now = { ...echt, day: new Date(Date.parse(echt.today) + 864e5).toISOString().slice(0, 10), min: 600, live: false }; try { return f(); } finally { S.now = echt; } };
const weer3 = () => metDag(weerNu3), zin3 = () => metDag(zinNu3);
function weerNu3() {
  S.ladder ??= store.get('ladder', {});                                                                           // zon, wolken en neerslag voor het tijdstip van de schuif
  const min = Math.round(480 + frame * 30), w = wolken(min), L = luchtNu(), oud = S.now.live && min < S.now.min - 30, H = S.ladder?.uurHoog || S.ladder?.kortHoog ? Z.maakHoogte(S.ladder.uurHoog, S.ladder.kortHoog) : null, rv = !oud && H?.(when(S.now.day, 0) + (min - 480) * 6e4), i = uurNr(min, S.now.day), c = gebCtx();
  const X = GG.map(G => B.toestand(S.net, G, min, { ...c, allow: {}, st: { trail: S.st.trail.map(() => 'open') } })), l = GG.map(G => oud ? null : L?.(G.g, min) ?? null), k = w.cam && w.cam.w >= .5 ? w.cam.x : null;
  const weet = GG.flatMap((G, j) => { const m = toppen?.filter(p => p.g === G.g).map(p => p.m) ?? []; return l[j]?.nevel == null || !m.length ? [] : [{ la: G.plek[0], lo: G.plek[1], m: m.reduce((a, b) => a + b) / m.length, in: l[j].nevel >= .5 }]; }); if (k) weet.push({ la: MOZART[0], lo: MOZART[1], m: 1850, in: k.weer === 'mist', cam: true });
  const veld = (rv || k) && Z.maakWolken(rv, weet, (la, lo) => w.op(1800, la, lo)), wolk = veld && ((la, lo) => { const W = veld(la, lo); if (!W || !k?.dalmist || W.dal) return W; return { ...W, dal: 1000, gezien: true, nat: W.nat.map((v, j) => Z.LAGEN[j] < 1000 ? 1 : Z.LAGEN[j] === 1000 ? Math.max(.5, v) : v) }; });      // ziet de webcam mist in het dal, dan tekenen we die tot 1.000 m: tot waar hij echt reikt weten we niet
  const bij = f => (la, lo) => { let s = 0, n = 0; GG.forEach((G, j) => { const v = l[j]?.[f]; if (v == null) return; const g = 1 / (afst([la, lo], G.plek) ** 2 + 1); s += g * v; n += g; }); return n ? s / n : null; }, val = bij('val'), lim = bij('lim');
  nu3 = { min, w, X, l, wolk, oud, k, rv: !!rv && Z.profiel(rv, ...MOZART).every(v => v != null) }; if (!sunTable(S.now.day)) needTerrain().then(() => { if (S.terrain.dem) { metDag(() => sunTable(S.now.day)); zin3(); } }); tekens3.forEach((e, j) => { const [n, q, t] = uurTeken(X[j]); if (e.dataset.n !== n + q) { e.dataset.n = n + q; e.innerHTML = ic(n, q) + `<span class="stem">${t}</span>`; } }); zin3();
  const v = i >= 0 ? S.wx?.[0]?.h?.[i] : null, d = i >= 0 ? S.wx?.[0]?.d?.[i] : null; if (drie && S.laag === 'drie') { drie.B.zetWeer({ day: S.now.day, f: frame, op: (e, la, lo) => w.op(e, la, lo) ?? 0, wind: v != null && d != null ? { v: v / 3.6, d } : null, wolk, neer: (la, lo) => { const a = val(la, lo); return a == null ? null : { val: a, lim: lim(la, lo) ?? 0 }; } }); drie.wek(true); }
}
const meter = m => String(Math.round(m / 100) * 100).replace(/(\d)(\d{3})$/, '$1.$2') + '\u00a0m';
function wolkZin(G, x) {                                                                      // hoe hoog hangen de wolken bij deze berg? '' als er weinig zijn
  const W = nu3.wolk?.(...G.plek), c = nu3.w.op(1800, ...G.plek), top = Math.max(...G.liften.map(i => S.net.nodes[S.net.lifts[i].s.at(-1)][2])), dal = W?.gezien ? G === GG[kant3] ? 'Mist in het dal, volgens de webcam' : '' : W?.dal ? `Mist in het dal tot ongeveer ${meter(W.dal)}` : ''; if (nu3.oud) return ''; const lucht = x?.nevel >= .5 || c > .4;
  if (!W || !nu3.rv) return nu3.k?.weer === 'mist' ? `De webcam op 1.850 m zit in de mist` : [lucht ? 'Hoe hoog de wolken hangen weet ik niet' : '', nu3.k?.dalmist ? 'Mist in het dal, volgens de webcam' : ''].filter(Boolean).join('. '); if (W.basis == null) return [lucht && c > .8 ? 'De wolken hangen boven de toppen' : '', dal].filter(Boolean).join('. ');
  return [`Wolken vanaf ongeveer ${meter(W.basis)}${W.basis < top - 60 ? ': de toppen zitten erin' : ', boven de toppen'}`, dal].filter(Boolean).join('. ');
}
function zinNu3() {                                                                            // onder de kaart: de berg waar je omheen draait, of het hele gebied
  if (!nu3 || S.laag !== 'drie') return; const { min, X, l, w } = nu3, G = GG[kant3]; if (!G) { $('bron3').textContent = ''; $('lucht').textContent = (z => [luchtTekst(min) + buiKaart(min, !z), z])(wolkZin(GG[2], l[2])).filter(Boolean).join('. '); return; }
  const x = X[kant3], c = x.wolk, n = l[kant3], zon = l[kant3]?.nevel >= .5 && x.mist == null || x.mist ? 'geen zon' : c > .8 ? 'bewolkt' : x.geo == null ? 'zon nog niet berekend' : x.geo < .05 ? 'pistes in de schaduw' : `${x.geo > .975 ? 'alle pistes' : `${Math.max(5, Math.round(x.geo * 20) * 5)}% van de pistes`} in de zon${c == null ? ' bij een heldere lucht' : c > .4 ? ', met wolken ertussen' : ''}`, bui = !n || n.val == null ? '' : n.val < Z.ZICHT.vlok ? '' : n.nat >= .5 ? 'Het regent' : `Het sneeuwt${n.lim >= Z.ZICHT.dal ? `, onder ${meter(n.lim)} regen` : ''}`;
  const k = w.cam && w.cam.w > .5 && afst(G.plek, MOZART) < 5 ? `webcam ${hm(w.cam.x.m)}` : w.weer ? 'weerbericht' : ''; $('lucht').innerHTML = `<b>${up(KANT(G.g))}</b>: ${[bui && zon !== 'geen zon' && c <= .8 ? '' : zon, bui, wolkZin(G, n)].filter(Boolean).join('. ')}`; if (k) $('lucht').insertAdjacentHTML('beforeend', `<span class="smal"> (${k})</span>`); $('bron3').textContent = k;
}
$('map3d').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !drie) return; if (b.dataset.kant) drie.naarKant(+b.dataset.kant); else ({ rond: () => drie.draai(), dichter: () => drie.zoom(.6), verder: () => drie.zoom(1.65) })[b.id]?.(); });
function ownButtons(cur) {                                                                    // wat jij op het bord ziet, gaat voor. Weet de app niets, dan kun je allebei kiezen
  const k = (v, t) => `<button data-own="${v}">${t}</button>`;
  return !draait() ? '' : `<div class="rij vast">${cur === 'unknown' ? k('open', 'Hij is open') + k('closed', 'Hij is dicht') : cur === 'closed' ? k('open', 'Klopt niet: hij is open') : k('closed', 'Klopt niet: hij is dicht')}</div>`;
}
function setOwn(b, key) { b.querySelectorAll('[data-own]').forEach(k => k.onclick = () => { S.own.v[key] = k.dataset.own; store.set('own', S.own); recompute(); closeSheet(); render(); }); }
function liftSheet(i) {
  const l = S.net.lifts[i], s = S.st.lift[i], q = C.queue(S.net, i, ctx(), S.now.min), w = waited(i);
  sheet(esc(l.nm), `<div class="blok"><p>${standZin(s, S.own.v[l.nm], l.k)}</p><p class="mut">${S.net.nodes[l.s[0]][2]} naar ${S.net.nodes[l.s.at(-1)][2]} m, ongeveer ${Math.round(l.min)} min${l.cap ? `, ${l.cap} personen per uur` : ''}.</p>${q.level ? `<p>${q.level > 1 ? 'Grote kans' : 'Kans'} op een rij: ${esc(q.why.join(', '))}.</p>` : ''}${w ? `<p>Gemeten wachttijd: ${w.n > 1 ? 'meestal rond ' : ''}${minuten(w.mid)}${w.n > 1 ? `, van ${Math.round(w.lo)} tot ${Math.round(w.hi)}` : ''} (${metingen(w.n)}).</p>` : ''}<div class="rij vast"><button class="hoofd" data-lift="${i}">${S.now.live ? 'Ik zit in deze lift' : 'Kijk vanaf deze lift'}</button></div></div>${ownButtons(s)}`, b => setOwn(b, l.nm));
}
const pisteSneeuw = I => { const f = sneeuwNu(), s = f && Sn.samen(I.flatMap(j => f(j, S.now.min) ?? [])); return s ? `<ul class="f">${feit('sneeuw', sneeuwTekst(s), 1)}${s.bult >= .25 ? feit('bult', 'Kans op bulten', 1) : ''}</ul>` : ''; };
function pisteSheet(i) {
  const t = S.net.trails[i], s = S.st.trail[i], tab = sunTable(S.now.day), key = C.runKey(t), same = S.net.trails.map((x, j) => j).filter(j => C.runKey(S.net.trails[j]) === key), d = same.every(j => S.done.has(S.net.trails[j].id));
  const tot = same.reduce((a, j) => a + S.net.trails[j].len, 0), sun = f => same.reduce((a, j) => a + tab.trails[j * N + f] / 200 * S.net.trails[j].len, 0) / tot;
  sheet(`<div class="nrs">${badge(t)}<h1>${esc(up(naam(t)))}</h1></div>`, `<div class="blok"><p>${up(SOORT[t.d])}, ${km(tot)}. ${standZin(s, S.own.v[key] === s, t.k[0]?.split('#')[0])}</p>${tab ? `<div class="strook" role="img" aria-label="Zon per half uur">${Array.from({ length: N }, (_, f) => `<i style="background:color-mix(in srgb,var(--zon) ${Math.round(sun(f) * 100)}%,var(--schaduw))"></i>`).join('')}</div><div class="as"><span>08:00</span><span>geel is zon, blauw is schaduw</span><span>16:30</span></div>` : ''}${pisteSneeuw(same)}<div class="rij vast"><button data-gedaan aria-pressed="${d}">${ic('check')}${d ? 'Gedaan' : 'Zet op gedaan'}</button></div><p class="mut">${d ? 'Telt minder mee bij je voorstellen.' : 'Dan telt hij minder mee bij je voorstellen.'}</p></div>${ownButtons(s)}`, b => { setOwn(b, key); b.querySelector('[data-gedaan]').onclick = () => { same.forEach(j => S.done[d ? 'delete' : 'add'](S.net.trails[j].id)); store.set('done', [...S.done]); closeSheet(); }; });
}

// ---------- wachttijden uit een GPX-bestand ----------
async function readFiles(files) {
  let pts = 0, rides = 0, got = 0, twice = 0;
  for (const f of files) {
    const p = G.readGpx(await f.text()), r = G.waits(S.net, p), add = r.waits.filter(w => !S.wacht.some(x => x.l === w.l && Math.abs(x.t - w.t) < 9e4));     // dezelfde dag nog een keer telt niet dubbel
    pts += p.length; rides += r.rides; got += r.waits.length; twice += r.waits.length - add.length; S.wacht.push(...add);
  }
  S.wacht.sort((a, b) => b.t - a.t); store.set('wacht', S.wacht); const less = rides - got;
  waitSheet(!pts ? 'Hier staat geen spoor met tijden in. Kies een GPX-bestand van een opgenomen skidag.' : !rides ? 'Geen liftrit in dit gebied gevonden.' : `${rides} ${rides === 1 ? 'liftrit' : 'liftritten'} gevonden, ${metingen(got)}.${less ? ` ${less === 1 ? 'Eén rit telt' : `${less} ritten tellen`} niet mee: aankomst niet te zien, of langer dan ${G.WAIT.max} min stil.` : ''}${twice ? ' Wat er al in stond, telt niet dubbel.' : ''}`);
  if (S.tab === 'meer') renderMeer();
}
function waitSheet(msg = '') {
  const day = t => new Date(t).toLocaleString('nl-NL', { timeZone: 'Europe/Vienna', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  sheet('Gemeten wachttijden', `${msg ? `<p>${msg}</p>` : ''}${S.wacht.length ? `<p class="mut">Stond je stil voor koffie in plaats van in de rij? Tik die meting aan om hem te wissen.</p><div class="lijst">${S.wacht.map((w, j) => `<button data-weg="${j}">${esc(w.l)}<span>${day(w.t)}, ${minuten(w.m)}</span></button>`).join('')}</div>` : ''}`);
}

// ---------- tab Meer ----------
function tikStand() {                                                                         // hoe goed is de schatting van de sneeuw? Alleen te zeggen met wat jij doorgaf
  const T = S.tik.filter(q => q.k && q.schat), n = T.filter(q => q.k === q.schat.k).length; return S.tik.length ? `<h2 class="kopje">Sneeuw</h2><div class="blok"><p>${T.length ? `Mijn schatting klopte ${n} van de ${T.length} keer dat jij doorgaf hoe de sneeuw lag.` : 'Je gaf bulten door. Hoe de sneeuw lag nog niet.'}</p><div class="rij vast"><button data-tikdeel>${ic('deel')}Deel je meldingen</button></div></div>` : '';
}
function renderMeer() {
  const tot = S.net.trails.reduce((a, t) => a + t.len, 0), dn = S.net.trails.filter(t => S.done.has(t.id)).reduce((a, t) => a + t.len, 0), o = S.st.lift.filter(x => x === 'open').length;
  const open = Object.fromEntries(['hoe', 'bronnen'].map(k => [k, $(k)?.open ? ' open' : '']));
  $('meer').innerHTML = `<h1>Meer</h1>
    ${S.files[0] ? `<h2 class="kopje">Liften</h2><div class="blok"><p>${vers() ? `${o} van de ${S.net.lifts.length} liften zijn open.` : `${nuDicht()} ${up(toen())} waren er ${o} van de ${S.net.lifts.length} open.`}</p><div class="rij vast"><button data-ververs>${ic('ververs')}Ververs nu</button></div></div>` : ''}
    <h2 class="kopje">Slaapplek</h2><div class="blok"><p>Hier wil je aan het eind van de dag terug zijn.</p><select id="basis" aria-label="Slaapplek">${Object.keys(S.net.base).map(b => `<option${b === S.base ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
    <h2 class="kopje">Welke pistes wil je?</h2><div class="keus drie">${Object.entries(KL).map(([k, n]) => `<button data-kl="${k}" aria-pressed="${S.allow[k] !== false}"><span class="no ${k}">${S.allow[k] !== false ? ic('check') : ''}</span>${up(n)}</button>`).join('')}</div>
    <h2 class="kopje" id="wens">Wat telt extra mee?</h2><div class="keus" role="group" aria-labelledby="wens">${[['zon', 'Zon'], ['sneeuw', 'Sneeuw'], ['rustig', 'Geen rij'], ['nieuw', 'Nieuw']].map(([k, n]) => `<button data-focus="${k}" aria-pressed="${S.focus.has(k)}">${ic(k === 'rustig' ? 'rij' : k)}${n}</button>`).join('')}</div>
    ${tikStand()}<h2 class="kopje">Al gedaan</h2><div class="blok"><p>${km(dn)} van ${km(tot)} aan verschillende pistes.</p><div class="balk"><i style="width:${(dn / tot * 100).toFixed(1)}%"></i></div>${S.done.size ? '<div class="rij vast"><button data-wis>Wis gedane pistes</button></div>' : ''}</div>
    <h2 class="kopje">Wachttijden meten</h2><div class="blok"><p>Heb je een skidag opgenomen met een horloge of app? Kies het GPX-bestand, dan meet de app hoe lang je bij elke lift stond. Het bestand blijft op je telefoon.</p><div class="rij vast"><button data-gpx>Kies GPX-bestand</button>${S.wacht.length ? `<button data-metingen>Bekijk ${metingen(S.wacht.length)}</button>` : ''}</div></div>
    <h2 class="kopje">Delen</h2><div class="blok"><p>Stuur de link door. Zo staat hij als app op een iPhone:</p>${stappen()}<div class="rij vast"><button data-deel>${ic('deel')}Deel deze app</button></div></div>
    ${standLine()}
    <h2 class="kopje">Uitleg</h2><details id="hoe"${open.hoe}><summary>Hoe rekent de app?${ic('verder')}</summary><div>
    <p><b>Waar het goed is</b> gaat over het uur nadat je er aankomt, in vijf gebieden. Hoe de sneeuw ligt telt het zwaarst, dan het zicht, dan de zon. Wind en kou, kans op een rij en pistes die je nog niet deed tellen licht mee. Wat je bij "Wat telt extra mee?" aantikt, telt vier keer zo zwaar. Verder weg moet duidelijk beter zijn, anders zegt de app: blijf hier. Die weging is een keuze van de app, geen meting. Wat hij niet weet, telt voor elk gebied als gemiddeld en staat erbij.</p>
    <p><b>Weet de app niet waar je bent</b>, dan rekent hij op het startscherm vanaf je slaapplek, met de reistijd erbij. Voor de middag rekent hij vanaf het gebied dat hij daarvoor noemde.</p>
    <p><b>Wind en kou</b> komen uit het weerbericht. Of een gebied beschut ligt, rekent de app uit met de windrichting en de vorm van de bergen. Dat is niet ter plekke gemeten. Bij windstoten vanaf ${B.WEEG.dicht} km/u waarschuwt hij dat hoge liften dicht kunnen gaan. Of dat gebeurt, weet hij pas als het in de liftstand staat.</p>
    <p><b>Open of dicht</b> komt van snow-space.com. Een programma leest die pagina overdag ongeveer elke 20 minuten. Lukt dat niet, of staat iets er niet op, dan komt het van LiftRadar, dat rond 08:20, 09:40 en 13:40 kijkt. Er staat altijd bij van hoe laat de stand is. Er kan dus iets veranderd zijn: de borden gaan voor.</p>
    <p><b>Rijen</b> zijn een inschatting: de app zegt waar een rij aannemelijk is en waarom. Minuten noemt hij alleen bij liften waar je zelf hebt gemeten.</p>
    <p><b>Zon</b> volgt uit de zonnestand en een hoogtemodel. Bomen en gebouwen tellen niet mee. Een programma leest overdag ongeveer elke 20 minuten de webcam boven op de Flying Mozart uit: zon, wolken of mist, met het tijdstip van het beeld. Het weerbericht komt van vijf plekken in het gebied. Rond de Flying Mozart gaat het webcambeeld daarop voor, tot het een uur oud is, en de app zegt erbij als die twee elkaar tegenspreken. Verderop telt het beeld minder, want één camera ziet niet het hele gebied. Op de kaart is grijs bewolkt.</p>
    <p><b>Wanneer het sneeuwt</b> komt van GeoSphere, de Oostenrijkse weerdienst, voor de liftstations boven ${Z.ZICHT.hoog} m in elk gebied: per kwartier voor de komende 3 uur, daarna per uur. De app rekent 1 mm neerslag als 1 cm sneeuw.</p>
    <p><b>Zicht</b> is een inschatting, niemand meet het in meters. Is de lucht op de toppen bijna verzadigd, dan zit je daar waarschijnlijk in de wolken. Op 146 webcambeelden van december 2026 klopte dat bij 9 van de 10, gerekend met gemeten vocht. Hoe goed de verwachting het doet, is nog niet gemeten. Ook sneeuwval telt mee, en langs bos zie je dan meer. Rond de Flying Mozart gaat de webcam voor.</p>
    <p><b>In 3D</b> zie je het tijdstip van de schuif: waar de zon staat, de schaduw van de bergen, hoe hoog de wolken hangen en waar het sneeuwt. De wolkenhoogte rekent de app uit met de luchtvochtigheid die GeoSphere verwacht op 30 plekken tussen 750 en 2.700 m. Dat kan een paar honderd meter schelen, en boven 2.600 m weet hij het niet. Hoeveel wolken er zijn en hoe hoog ze hangen, komt uit gegevens. De vorm van een wolk en de plek waar de zon doorbreekt zijn getekend. Ziet de webcam mist in het dal, dan tekent de app die tot 1.000 m: hoe hoog die echt komt, weet hij niet. Bos staat waar de satelliet bos zag, maar elke boom apart is getekend. De schaduw van bomen zie je wel, maar telt niet mee in de percentages zon. Masten, stoeltjes, paaltjes, ramen van hutten en de breedte van pistes zijn nagebouwd met gangbare maten. Stoeltjes bewegen alleen als de lift vandaag open is.</p>
    <p><b>Batterij:</b> is de app niet in beeld, dan doet hij niets: geen gps, geen 3D, geen internet. De gps gaat alleen aan als je op je plek tikt, meet tot je lift zeker is (hooguit ${GPS.aan / 1000} seconden) en gaat dan uit. Zit je in een andere lift, tik dan opnieuw. In 3D staan sneeuw, wolken en stoeltjes stil als je 12 seconden niets aanraakt. 3D kost wel meer stroom dan de pistekaart.</p>
    <p><b>Hoe de sneeuw ligt</b> meet niemand, het is een schatting. De app houdt per piste van uur tot uur bij hoeveel er viel, dooide en weer aanvroor in de laatste ${Sn.SNEEUW.terug} dagen, met gemeten weer van GeoSphere op 15 plekken en de zon op die piste. Vanaf nu rekent hij door met de verwachting. Hij gaat ervan uit dat elke piste 's avonds gewalst wordt. Bulten verwacht hij waar het steil is en de sneeuw zacht, naarmate de dag vordert. De grenzen zijn gekozen, niet geijkt. Tik je aan hoe het echt is, dan gaat dat ${Sn.SNEEUW.tik / 60} uur voor, en bij Meer zie je hoe vaak de schatting klopte.</p>
    <p><b>De terugweg</b> is gerekend met rustig skiën, ${C.RULES.waitSafe} minuten wachten per lift en sluiting om ${hm(S.tijd.close)}. Vanaf 1 februari draaien de liften een kwartier langer. Sluit een lift eerder, dan staat dat bij de lift zelf: de app weet het niet. Hij begint er pas over als je minder dan ${C.RULES.warn} minuten speling hebt, of als er iets dicht is. Kom je er op ski's niet, dan rekent hij met liften die je volgens snow-space.com ook naar beneden brengen. Hoe vaak een lift dit seizoen dicht stond, houdt LiftRadar bij.</p>
    <p><b>Lawines:</b> deze app is alleen voor geopende pistes. Kijk voor alles daarbuiten op <a href="https://lawine.salzburg.at/en" target="_blank" rel="noopener">het officiële lawinebulletin</a>.</p>
    </div></details><details id="bronnen"${open.bronnen}><summary>Bronnen${ic('verder')}</summary><div><p>Pistes, liften en hutten: © OpenStreetMap contributors en OpenSkiData, via SlopePlan open data (ODbL). Liftstand: snow-space.com en LiftRadar, liftradar.eu (CC BY 4.0). Weer: Open-Meteo.com (CC BY 4.0). Sneeuw, zicht en wolkenhoogte: GeoSphere Austria, data.hub.geosphere.at (CC BY 4.0). Antwoordt Open-Meteo niet: MET Norway, api.met.no (<a href="https://creativecommons.org/licenses/by/4.0/deed.nl" target="_blank" rel="noopener">CC BY 4.0</a>). Hoogtes: Terrain Tiles op AWS. Bos, dorpen en water op de pistekaart en in 3D: © ESA WorldCover project, bevat bewerkte Copernicus Sentinel-gegevens (2021) (CC BY 4.0). Webcam: Panomax, snow-space.panomax.com. Kaart: Leaflet.</p></div></details>`;
}

// ---------- gps ----------
let zoekMij = false;                                                                         // op de kaart is om je eigen plek gevraagd
function naarMij() {
  const p = S.fixes.at(-1); $('plek').setAttribute('aria-busy', zoekMij && S.gps === 'zoekt'); if (!zoekMij || S.tab !== 'kaart' || S.gps === 'zoekt') return; zoekMij = false;
  S.gps === 'aan' && p ? S.laag === 'drie' ? drie?.naar([p.lat, p.lon], 1500) : map.setView(plek([p.lat, p.lon]), 15, { animate: false }) : sheet('Je plek', `<div class="blok">${gpsNote()}</div>`);
}
// Na het scherm kost de gps de meeste stroom. Daarom meet hij alleen als je erop tikt (gevraagd in december 2026): tot je lift of piste zeker is, hooguit 25 s, en dan gaat hij uit.
const GPS = { aan: 25e3, zoek: 45e3, stip: 6e5 };                                            // in ms, gekozen. zoek: zo lang als er nog helemaal geen punt is. stip: zo lang blijft je plek op de kaart staan
let watch = null, gpsKlok = 0, gpsStart = 0, gpsVoor = 0;                                    // gpsVoor: wat je daarvoor zelf koos, mag de gps veranderen
function gpsUit() { if (watch != null) navigator.geolocation.clearWatch(watch); clearTimeout(gpsKlok); watch = null; gpsKlok = 0; }
const mijnPlek = () => { const p = S.fixes.at(-1); return p && Date.now() - p.t < GPS.stip ? p : null; };
function gpsKlaar() {
  const p = S.fixes.at(-1), r = p?.t >= gpsStart ? C.locate(S.net, S.fixes) : null; if (!r && watch != null && Date.now() - gpsStart < GPS.zoek - 500) { gpsKlok = setTimeout(gpsKlaar, GPS.zoek - GPS.aan); return; }
  gpsUit(); if (!r) S.gps = 'geen'; else if (r.kind === 'buiten' && !S.run) { if (S.loc && !(S.loc.manual > gpsVoor)) S.loc = null; S.dal = C.bijDal(S.net, [p.lat, p.lon]) ?? false; } else if (r.kind === 'ver') S.dal = null;      // wel een plek, maar niet bij een lift of piste: dan klopt de vorige niet meer
  render(); if (!verder()) naarMij();
}
function startGps(voor) {
  if (!navigator.geolocation) { S.gps = 'geweigerd'; render(); return verder() || naarMij(); }
  gpsUit(); if (S.gps !== 'aan' || !(Date.now() - S.fixes.at(-1)?.t < 6e4)) S.gps = 'zoekt'; gpsStart = Date.now(); if (voor) gpsVoor = gpsStart; gpsKlok = setTimeout(gpsKlaar, GPS.aan);
  watch = navigator.geolocation.watchPosition(onFix, e => { if (e.code !== 1) return; S.gps = 'geweigerd'; gpsUit(); render(); if (!verder()) naarMij(); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }); render(); naarMij();
}
function onFix(p) {
  const { latitude: lat, longitude: lon, accuracy: acc } = p.coords, t = Date.now(); S.fixes.push({ lat, lon, acc, t }); S.fixes = S.fixes.filter(f => t - f.t < 18e4).slice(-40);   // eigen klok: de tijd bij een gps-punt verschilt per browser
  const r = C.locate(S.net, S.fixes), was = JSON.stringify([S.loc?.kind, S.loc?.i, S.loc?.sure, S.gps, S.near]); S.gps = r.kind === 'ver' ? 'ver' : 'aan'; S.near = r.near || [];
  const held = S.loc?.manual > gpsVoor && Date.now() - S.loc.manual < 6e5;
  if ((r.kind === 'lift' || r.kind === 'piste') && !(held && !(r.sure && r.kind === 'lift')) && !(S.run && !(r.sure && r.kind === 'lift' && r.i !== S.loc?.i))) { if (S.loc?.i !== r.i || S.loc?.kind !== r.kind) { S.run = null; S.more = false; } S.loc = { ...r, om: clock().min }; }
  if (watch != null && (r.sure && acc < 60 || r.kind === 'ver' && acc < 2000 || r.kind === 'buiten' && acc < 60 && C.bijDal(S.net, [lat, lon]))) return gpsKlaar();
  if (was !== JSON.stringify([S.loc?.kind, S.loc?.i, S.loc?.sure, S.gps, S.near])) render(); else if (S.tab === 'kaart' && S.laag === 'drie') drie?.zetMij([lat, lon]); else if (S.tab === 'kaart' && me) me.setLatLng(plek([lat, lon]));
  naarMij();
}

// ---------- bediening ----------
const VIEW = { nu: renderNu, weer: renderWeer, kaart: renderMap, meer: renderMeer };
function render() { if (!S.net || !S.st) return; S.now = clock(); VIEW[S.tab](); keep(); lichtrand(); }
function lichtrand() {                                                                              // de lichtrand achter de statusbalk krijgt de kleur van de lucht, tot je naar beneden schuift
  const h = S.tab === 'nu' && scrollY < 30 && document.querySelector('#nu .held'), k = h ? getComputedStyle(h).getPropertyValue('--top').trim() : ''; if (k === lichtrand.k) return; lichtrand.k = k;
  document.documentElement.style.setProperty('--rand', k || 'var(--bg)'); const v = k || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = v; });
}
addEventListener('scroll', lichtrand, { passive: true });
const keep = () => store.set('sessie', { t: Date.now(), net: S.net?.id, loc: S.loc, dal: S.dal, run: S.run, doel: S.doel, hut: tocht?.hut });
function show(t) { S.tab = t; for (const k in VIEW) $(k).hidden = k !== t; document.querySelectorAll('nav button').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')); render(); if (t !== 'kaart') { drie?.uit(); window.scrollTo(0, 0); } }
const toggle = (set, k, key) => { set.has(k) ? set.delete(k) : set.add(k); store.set(key, [...set]); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.tab) { if (d.tab === 'kaart') { if (tocht?.hut == null) tocht = null; gezocht = null; } show(d.tab); }      // een route naar een hut blijft staan tot je hem sluit, ook als je even bij Nu kijkt
  else if (d.laag) { S.laag = d.laag; store.set('laag', S.laag); renderMap(); opnieuw(); }
  else if ('gps' in d && naPlek && $('blad').open) { b.textContent = 'Je plek zoeken…'; b.disabled = true; startGps(true); }
  else if ('gps' in d) { if ($('blad').open) { S.loc = S.run = null; closeSheet(); show('nu'); } startGps(true); }
  else if ('eten' in d) { vraagHut = gezocht ? vraagHut : ''; alleHutten = false; etenSheet(); }
  else if (d.dal) pickDal(d.dal);
  else if (d.hut) hutSheet(+d.hut);
  else if (d.stap) naarStap(+d.stap);
  else if ('sluitweg' in d) { tocht = gezocht = null; renderMap(); }
  else if ('kies' in d) chooser();
  else if (d.lift) { const i = +d.lift; pickLift(i, S.net.lifts[i].both && d.van != null && +d.van === S.net.lifts[i].s.at(-1)); }
  else if (d.focus) { toggle(S.focus, d.focus, 'focus'); S.more = false; render(); }
  else if (d.sneeuw) { tikAf(d.sneeuw); render(); }
  else if ('tikdeel' in d) { const t = tikTekst(); (navigator.share ? navigator.share({ text: t }) : navigator.clipboard.writeText(t).then(() => b.textContent = 'Gekopieerd')).catch(() => {}); }
  else if (d.neem) { S.run = shown[d.neem]; for (const x of S.run.path) if (x.t === 'p') S.done.add(S.net.trails[x.i].id); store.set('done', [...S.done]); render(); window.scrollTo(0, 0); }
  else if (d.gebied) gebiedSheet(+d.gebied);
  else if (d.doel) { S.doel = +d.doel; S.run = null; closeSheet(); show('nu'); window.scrollTo(0, 0); }
  else if ('geendoel' in d) { S.doel = null; render(); window.scrollTo(0, 0); }
  else if ('wegkaart' in d) opKaart({ ...weg });
  else if (d.kaart) { const o = d.kaart === '-1' ? S.run : shown[d.kaart]; opKaart({ kop: d.kaart === '-1' ? 'Je afdaling' : 'Deze afdaling', min: o.min, p: o.path }); }
  else if ('anders' in d) { for (const x of S.run.path) if (x.t === 'p') S.done.delete(S.net.trails[x.i].id); store.set('done', [...S.done]); S.run = null; render(); }
  else if ('meer' in d) { S.more = !S.more; render(); }
  else if ('terug' in d) routeHome();
  else if (d.kl) { S.allow[d.kl] = S.allow[d.kl] === false; if (!Object.values(S.allow).some(Boolean)) S.allow[d.kl] = true; store.set('allow', S.allow); recompute(); renderMeer(); }
  else if ('wis' in d) { if (d.zeker) { S.done.clear(); store.set('done', []); renderMeer(); } else { d.zeker = 1; b.textContent = 'Zeker weten? Tik nog een keer'; } }
  else if ('zetop' in d) sheet('Zet op je beginscherm', `<div class="blok">${stappen()}</div>`);
  else if ('gpx' in d) $('gpx').click();
  else if ('metingen' in d) waitSheet();
  else if (d.weg) { if (d.zeker) { S.wacht.splice(+d.weg, 1); store.set('wacht', S.wacht); const y = $('blad').scrollTop; waitSheet(); $('blad').scrollTop = y; if (S.tab === 'meer') renderMeer(); } else { d.zeker = 1; b.lastChild.textContent = 'Wissen? Tik nog een keer'; } }
  else if ('ververs' in d) { b.textContent = 'Bezig…'; refresh(true); }
  else if ('deel' in d) { const u = location.origin + location.pathname; (navigator.share ? navigator.share({ title: 'Pistewijs', url: u }) : navigator.clipboard.writeText(u).then(() => b.textContent = 'Link gekopieerd')).catch(() => {}); }
  keep();
});
document.addEventListener('change', e => { if (e.target.id === 'basis') { S.base = e.target.value; store.set('base', S.base); recompute(); renderMeer(); } });
$('gpx').addEventListener('change', async e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) await readFiles(f); });
let raf = 0; $('uur').addEventListener('input', e => { stil(); frame = S.laag === 'drie' ? stap3(+e.target.value) : +e.target.value; follow = false; $('klok').textContent = hm(Math.round(480 + frame * 30)); cancelAnimationFrame(raf); raf = requestAnimationFrame(zonOp); });
$('nuknop').addEventListener('click', () => { stil(); morgen3 = false; follow = true; zonOp(); });
$('morgen').addEventListener('click', () => { stil(); morgen3 = !morgen3; follow = !morgen3; zonOp(); });
let speelt = 0;                                                                              // de dag afspelen: de zon loopt van 08:00 tot 16:30 over de berg
const stil = () => { speelt = 0; $('speel').setAttribute('aria-label', 'Speel de dag af'); $('speel').innerHTML = ic('speel'); };
$('speel').addEventListener('click', async () => {
  if (speelt) return stil(); const ik = speelt = Date.now(); $('speel').setAttribute('aria-label', 'Stop'); $('speel').innerHTML = ic('pauze'); follow = false; if (frame >= N - 1) frame = -1;
  while (speelt === ik && S.tab === 'kaart' && frame < N - 1) { const d3 = S.laag === 'drie'; frame = d3 ? stap3(Math.max(0, frame) + 1 / 6) : frame + 1; $('uur').value = frame; await zonOp(); if (d3) drie?.wek(); await new Promise(r => setTimeout(r, d3 ? 45 : 330)); }
  if (speelt === ik) stil();
});
$('plek').addEventListener('click', () => { zoekMij = true; startGps(); });
document.addEventListener('touchstart', () => {}, { passive: true });                       // zonder dit laat Safari niet zien dat je een knop indrukt

async function refresh(force) {
  await Promise.all([loadStatus().then(() => { recompute(); render(); }), loadStand().then(n => { if (n) { recompute(); render(); } }), loadWeather(force).then(render), loadCam().then(render), loadLucht(force).then(n => { if (n) render(); }), loadSneeuw(force).then(n => { if (n) render(); })]);
  loadHistory();
}
async function start() {
  S.now = clock();
  try { S.net = C.makeNet(await getJson('data/net.json', 30000)); } catch { $('nu').innerHTML = '<h1>Laden mislukt</h1><p>Open de app één keer met internet, daarna werkt hij ook zonder.</p>'; return; }
  // iOS sluit apps op de achtergrond af: pak je plek en afdaling van daarnet weer op
  const last = store.get('sessie', null); if (last && last.net === S.net.id && Date.now() - last.t < 5 * HOUR / 4) { if (last.loc?.kind === 'lift' ? S.net.lifts[last.loc.i] : S.net.trails[last.loc?.i]) { S.loc = last.loc; S.run = last.run; S.doel = last.doel ?? null; } S.dal = last.dal ?? null; if (S.net.huts[last.hut]) tocht = { hut: last.hut, p: [], st: [] }; nieuwBeeld = true; }
  recompute(); render();
  refresh(); if (!sunTable(S.now.day)) needTerrain().then(() => { sunTable(S.now.day); render(); });
  // Niet in beeld? Dan doet de app niets: geen gps, geen tekening, geen klok en geen internet
  let klokje = 0, zoekt = false; const tik = () => { if ($('blad').open || S.tab !== 'nu' && S.tab !== 'weer') return; render(); loadCam().then(render); loadLucht().then(n => { if (n) render(); }); loadSneeuw().then(n => { if (n) render(); }); loadStand().then(n => { if (n) { recompute(); render(); } }); };
  const wakker = () => { clearInterval(klokje); klokje = document.hidden ? 0 : setInterval(tik, 6e4); }; wakker();
  document.addEventListener('visibilitychange', () => {
    wakker(); if (document.hidden) { zoekt = watch != null; gpsUit(); stil(); drie?.uit(); return; }
    const d = S.now.day; refresh(); if (zoekt) startGps(); zoekt = false; render(); if (S.now.day !== d && !sunTable(S.now.day)) needTerrain().then(render);
  });
}
window.__pw = S; window.__lift = liftSheet; window.__kaart = () => map; window.__drie = () => drie; window.__plek = p => plek(p);                                           // voor de schermtest
// Een nieuwe versie neemt het pas over als deze pagina helemaal geladen is. De volgende keer dat je opent, start dan de nieuwe.
async function offline() {
  if (!('serviceWorker' in navigator) || param.has('test')) return;
  const r = await navigator.serviceWorker.register('sw.js'), go = w => { const f = () => w.state === 'installed' && w.postMessage('wissel'); w.addEventListener('statechange', f); f(); };
  if (r.waiting || r.installing) go(r.waiting || r.installing); r.addEventListener('updatefound', () => go(r.installing));
}
start().then(offline).catch(() => {});
