// De tekenprogramma's voor de 3D-berg (berg3d.js). GLSL ES 3.00, zelf geschreven. Hier staat hoe iets eruitziet, in berg3d.js staat wat er is en waar.
import { RASTER } from './terrain.js';
export const RAND = 40, KX = 2 * (RASTER.bx0 - RAND), KY = 2 * (RASTER.by0 - RAND), KW = 2 * (RASTER.bx1 - RASTER.bx0 + 2 * RAND), KH = 2 * (RASTER.by1 - RASTER.by0 + 2 * RAND);   // het fijne raster (13 m): het skigebied en een kilometer eromheen
export const LAAG0 = 600, LAAGN = 21;                                                             // de lagen van LAGEN in js/zicht.js: 21 van 100 m, vanaf 600 m
export const C = RASTER.CS / 2, OX = RASTER.bx0 + RASTER.bx1, OY = RASTER.by0 + RASTER.by1;       // één punt in meters, en het midden van het skigebied
const f = v => Number.isInteger(v) ? v + '.' : String(v);

const KOP = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp sampler3D; precision highp sampler2DShadow;
const float C = ${f(C)}; const vec2 O = vec2(${f(OX)}, ${f(OY)}); const ivec2 K0 = ivec2(${KX}, ${KY}), KS = ivec2(${KW}, ${KH}), BS = ivec2(${RASTER.W}, ${RASTER.H});
uniform vec3 oog; uniform float tijd;
`;
// hoogte uit twee rasters: 13 m in het skigebied, 26 m daarbuiten
const HOOGTE = `
uniform sampler2D hK, hB;
float hoog(ivec2 p) {
  ivec2 k = p - K0; if (k.x >= 0 && k.y >= 0 && k.x < KS.x && k.y < KS.y) return texelFetch(hK, k, 0).r;
  vec2 q = clamp((vec2(p) + .5) * .5 - .5, vec2(0.), vec2(BS) - 1.001); ivec2 i = ivec2(q); vec2 f = q - vec2(i);
  return mix(mix(texelFetch(hB, i, 0).r, texelFetch(hB, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(hB, i + ivec2(0, 1), 0).r, texelFetch(hB, i + ivec2(1, 1), 0).r, f.x), f.y);
}
float hoogBij(vec2 w) {
  vec2 q = w / C + O - .5; ivec2 i = ivec2(floor(q)); vec2 f = q - vec2(i);
  return mix(mix(hoog(i), hoog(i + ivec2(1, 0)), f.x), mix(hoog(i + ivec2(0, 1)), hoog(i + ivec2(1, 1)), f.x), f.y);
}
`;
// licht: zon, blauwe schaduw, grijs onder wolken. Alles rekent in echt licht, pas op het eind wordt het een schermkleur
const LICHT = `
uniform vec3 zon, zonK, luchtK, verK, wolkK; uniform sampler2D ruis, weerA; uniform vec2 drift; uniform float zichtver;
vec2 weerPlek(vec2 w) { return (w / C + O - vec2(K0)) / vec2(KS); }
float wolkDeel(vec3 p) { vec3 o = textureLod(weerA, clamp(weerPlek(p.xz), .02, .98), 0.).rgb; return p.y < 1200. ? mix(o.r, o.g, smoothstep(900., 1200., p.y)) : mix(o.g, o.b, smoothstep(1200., 1800., p.y)); }
// Hoeveel zon komt er door de wolken? Bij half bewolkt ligt de helft in de zon: plekken die met de wind meeschuiven. Waar precies weet niemand, hoeveel wel
float zonDoor(vec3 p) {
  float w = wolkDeel(p); if (w < .04) return 1.; if (w > .96) return 0.;
  vec2 q = p.xz + zon.xz / max(zon.y, .12) * 1500. - drift; float n = textureLod(ruis, q / 5600., 0.).r * .7 + textureLod(ruis, q / 1900. + .37, 0.).r * .3;
  float g = mix(.24, .76, w); return (1. + .5 * w) * smoothstep(g - .04, g + .06, n) * smoothstep(.98, .85, w);
}
// Schaduw van bomen, hutten en masten, gezien vanaf de zon. Alleen rond de plek waar je naar kijkt. Schaduw van bergen zit in sB en sK
uniform sampler2DShadow schimK; uniform mat4 ZP; uniform float schimT;
float schim(vec3 p) {
  if (schimT <= 0.) return 1.; vec3 q = (ZP * vec4(p, 1.)).xyz * .5 + .5; vec2 e = min(q.xy, 1. - q.xy); float in_ = smoothstep(0., .1, min(e.x, e.y)); if (in_ <= 0.) return 1.;
  float s = 0.; for (int i = 0; i < 4; i++) s += texture(schimK, vec3(q.xy + (vec2(i & 1, i >> 1) - .5) * 1.3 / 2048., q.z)); return mix(1., s * .25, in_ * schimT);
}
vec3 beeld(vec3 l) { return pow(1. - exp(-l), vec3(1. / 2.2)); }
// Wolken. natK: hoe nat elke laag is (0 tot 1), uit js/zicht.js. De ruis maakt er flarden van: bij een half is de helft wolk
uniform sampler3D natK, ruis3; uniform sampler2D neer; uniform float mist, snij;
float flard(vec3 p) { vec3 r = p - vec3(drift.x, 0., drift.y); return textureLod(ruis3, r / vec3(2900., 1500., 2900.), 0.).r * .64 + textureLod(ruis3, r / vec3(910., 560., 910.) + .3, 0.).r * .36; }
float natBij(vec3 p) { return 1.18 * smoothstep(.14, .92, textureLod(natK, vec3(clamp(weerPlek(p.xz), 0., 1.), (p.y - ${f(LAAG0)} + 50.) / ${f(LAAGN * 100)}), 0.).r); }
float wolkD(vec3 p) { float n = natBij(p); return n < .03 ? 0. : smoothstep(1.08 - n, 1.42 - n, flard(p)); }
// Wat in de wolken ligt, wordt wit. Nooit helemaal: je moet de piste nog kunnen vinden
vec3 waas(vec3 k, vec3 P) {
  float d = distance(P, oog), a = 1. - exp(-pow(d / zichtver, 1.6)); if (mist > 0.) { float n = natBij(P); if (n > .03) { float f = flard(P); k = mix(k, wolkK * (.90 + .16 * f), mist * smoothstep(1.06 - n, 1.40 - n, f) * mix(.62, 1.12, f) * (1. - exp(-d / 260.))); } }
  float tegen = pow(max(dot(normalize(P - oog), zon), 0.), 4.); return mix(k, verK + zonK * .035 * tegen, min(1., a * (1. + tegen)));
}
`;

// ---------- terrein ----------
export const TERREIN_V = KOP + HOOGTE + `
layout(location=0) in vec2 g; layout(location=1) in vec4 knoop; uniform mat4 VP; out vec3 P;
void main() {
  int s = int(knoop.z); ivec2 p = ivec2(knoop.xy) + ivec2(g) * s; float h = hoog(p); vec2 w = (vec2(p) + .5 - O) * C;
  float m = clamp((distance(vec3(w.x, h, w.y), oog) / knoop.w - .8) / .18, 0., 1.); ivec2 o = (ivec2(g) & 1) * s;          // verderop is het raster grover: elk tweede punt schuift ongemerkt op zijn buren
  if (m > 0. && (o.x | o.y) != 0) h = mix(h, .5 * (hoog(p - o) + hoog(p + o)), m);
  P = vec3(w.x, h, w.y); gl_Position = VP * vec4(P, 1.);
}`;
export const TERREIN_F = KOP + LICHT + `
in vec3 P; out vec4 uit; uniform sampler2D nK, nB, sK, sB, bK, bB, lijn; uniform usampler2D idK; uniform float mpp, hoofd; uniform vec4 rand;
const vec3 KL[3] = vec3[3](vec3(.012, .133, .584), vec3(.651, .006, .023), vec3(.006));
void main() {
  vec2 rn = min(P.xz - rand.xy, rand.zw - P.xz) / 2600.; if (min(rn.x, rn.y) <= 0.) discard;
  vec2 k = weerPlek(P.xz), b = (P.xz / C + O) / 2. / vec2(BS), e = min(k, 1. - k) * vec2(KS) / 24.; float in_ = clamp(min(e.x, e.y), 0., 1.), afst = distance(P, oog), pm = afst * mpp;
  vec2 g = mix(texture(nB, b).rg, texture(nK, k).rg, in_); float schijn = mix(texture(sB, b).r, texture(sK, k).r, in_); vec4 l = mix(texture(bB, b), texture(bK, k), in_);   // l: bos, holte, huizen, water
  vec4 r1 = texture(ruis, P.xz / 97.), r2 = texture(ruis, P.xz / 700.), r3 = texture(ruis, vec2(P.x * .8 - P.z * .6, P.x * .6 + P.z * .8) / 1930.);
  // ---- piste: de dichtstbijzijnde lijn, precies uitgerekend. Van heel ver een gekleurde lijn, anders een geprepareerde baan van sneeuw met een doorlopende gekleurde rand, die naar binnen toe wegloopt: zo zie je aan welke kant de piste ligt, ook als alles wit is
  float best = 1e9, eerst = 1e9, bt = 0., bs = 0.; int bi = 0; vec2 ri = vec2(1., 0.);
  if (in_ > .5) { ivec2 q = ivec2(floor(k * vec2(KS) - .5)); int vorig = 0;
    for (int j = 0; j < 4; j++) { int id = int(texelFetch(idK, q + ivec2(j & 1, j >> 1), 0).r); bool k0 = id > 32767; id &= 32767; if (id == 0 || id == vorig || id == bi) continue; vorig = id;
      vec4 s = texelFetch(lijn, ivec2(id & 1023, (id >> 10) * 3), 0); vec2 ab = s.zw - s.xy, ap = P.xz - s.xy; float t = clamp(dot(ap, ab) / max(dot(ab, ab), .01), 0., 1.), d = length(ap - ab * t), z = sign(ab.x * ap.y - ab.y * ap.x), n = d; if (k0) { vec4 b = texelFetch(lijn, ivec2(id & 1023, (id >> 10) * 3 + 1), 0); if (d < (z > 0. ? mix(b.y, b.w, t) : mix(b.x, b.z, t))) n -= 1e4; }      // de gekozen afdaling gaat voor
      if (n < eerst) { eerst = n; best = d; bt = t; bi = id; ri = normalize(ab + 1e-5); bs = z; } } }
  float baan = 0., wit = 0., kleurig = 0., rib = 0., naad = 0., spoor = 0.; vec3 pk = vec3(0.); bool dicht = false, kies = false;
  if (bi > 0) {
    ivec2 a = ivec2(bi & 1023, (bi >> 10) * 3); vec4 w4 = texelFetch(lijn, a + ivec2(0, 1), 0), v = texelFetch(lijn, a + ivec2(0, 2), 0); float w = bs > 0. ? mix(w4.y, w4.w, bt) : mix(w4.x, w4.z, bt), s = v.y + bt * v.z; int vl = int(v.w);
    dicht = (vl & 1) > 0; kies = (vl & 2) > 0; pk = dicht ? vec3(.2, .24, .29) : KL[int(v.x)];
    float van = smoothstep(3.4, 1.7, w / pm), hw = max(w, (kies ? 3.2 : 1.7) * pm), aa = pm * .7, dw = max(.5, 1.7 * pm);        // van: 1 is ver weg (lijn), 0 is dichtbij (baan)
    baan = smoothstep(hw + aa, hw - aa, best); float rk = smoothstep(hw - aa, hw + aa, best) * smoothstep(hw + dw + aa, hw + dw - aa, best) * (dicht || kies ? 1. : .92);
    kleurig = max(mix(rk, baan, van), kies ? 0. : (1. - van) * baan * (dicht ? .10 : .025 + .26 * exp(-(hw - best) / max(1.6, min(w * .22, 5. * pm + 1.6))))); wit = van * smoothstep(hw + 1.5 * pm + aa, hw + 1.5 * pm - aa, best);
    if (dicht) kleurig *= mix(1., step(.45, fract(s / max(26., pm * 12.))), .85);
    // de baan zelf: vlak gemaakt, ribbels van de pistebully, een naad per werkgang en sporen naar beneden. Langs de rand een walletje
    float zij = best * bs, gang = fract(zij / 5.4 + .5) - .5; vec2 dw2 = vec2(-ri.y, ri.x); rib = (1. - van) * baan * (dicht ? .25 : 1.); naad = rib * smoothstep(.05 + .12 * pm, .0, abs(gang)) * smoothstep(2.4, .5, pm);
    spoor = rib * (texture(ruis, vec2(zij / 9., s / 230.)).r + texture(ruis, vec2(zij / 3.1 + .3, s / 120.)).r - 1.) * smoothstep(3., .6, pm); float r0 = (best - w - .8) / 1.7;
    g -= dw2 * dot(g, dw2) * .5 * rib; g += dw2 * (rib * (sin(zij * 15.7) * .16 * smoothstep(.17, .05, pm) + sign(gang) * naad * .10) - bs * (1. - van) * smoothstep(1.4, .4, pm) * r0 * exp(-r0 * r0) * .55);
  }
  // ---- sneeuw, bos, huizen, water
  float veeg = smoothstep(6., 1.5, pm); g += (1. - baan) * ((r1.rg - .5) * .10 * veeg + (r2.ga - .5) * .07 * smoothstep(40., 8., pm) + (texture(ruis, P.xz / 19.).ga - .5) * .16 * smoothstep(1., .2, pm));
  float bosg = smoothstep(.3, .62, l.r) * (1. - baan) * smoothstep(1200., 3200., afst); g += bosg * ((texture(ruis, P.xz / 330.).rg - .5) * 1.5 + (texture(ruis, P.zx / 710. + .4).rg - .5) * 1.2);      // boomkruinen: elk een lichte en een donkere kant
  vec3 N = normalize(vec3(-g.x, 1., -g.y)); float helling = (1. - N.y) * (1. - bosg);
  float bos = smoothstep(.3, .62, l.r + (r1.g - .5) * .5 * smoothstep(6., 1.5, pm) + (r2.g + r3.g - 1.) * .55 * smoothstep(2., 7., pm)) * (1. - baan), kroon = smoothstep(900., 4300., afst);                      // van dichtbij staan er echte bomen, van ver is het een donker dek
  vec3 al = vec3(.90, .925, .96) * (.93 + .10 * (r2.r - .5) + .05 * (r1.b - .5) * veeg); float rots = smoothstep(.36, .60, helling + (r1.g - .5) * .30 + (r2.r - .5) * .1) * (1. - baan) * (1. - l.r); al = mix(al, vec3(.17, .165, .17), rots * .8);
  vec3 dek = mix(vec3(.022, .046, .036), vec3(.085, .120, .115), clamp(.25 + (r1.g + texture(ruis, vec2(P.x * .53 - P.z * .85, P.x * .85 + P.z * .53) / 151.).g - 1.) * .8 * smoothstep(5., 1.2, pm) + (r3.r - .5) * .7 + (r2.g - .5) * .5, 0., 1.)); al *= 1. + rib * .06 - naad * .10 + spoor * .10; al *= mix(vec3(1.), vec3(.86, .885, .915) * (.94 + .16 * texture(ruis, P.xz / 23.).g), (1. - baan) * (1. - l.b) * smoothstep(9., 2.5, pm)); al = mix(al, mix(al * vec3(.80, .83, .84), dek, kroon), bos);
  al = mix(al, vec3(.46, .47, .50), smoothstep(.35, .65, l.b) * .5 * (1. - baan)); al = mix(al, vec3(.42, .55, .64), smoothstep(.4, .6, l.a) * (1. - baan));
  // ---- licht
  float zd = zonDoor(P), kom = max(dot(N, zon), 0.), wo = wolkDeel(P); float hol = clamp((l.g - .5) * 1.6, -.4, .3);
  vec3 amb = luchtK * (.62 + .38 * N.y + hol) * (1. + .16 * dot(N.xz, vec2(-.55, -.35))); float sch = schijn * zd * schim(P + vec3(0., .3, 0.)); amb *= mix(1., mix(.74, .9, kroon), bos); vec3 licht = zonK * kom * sch + amb;
  vec3 zie = normalize(oog - P); float glans = pow(max(dot(N, normalize(zon + zie)), 0.), 40.) * (.10 + .30 * rib) * (1. - bos) * sch;                                     // laag licht glijdt over de sneeuw
  glans += step(.985, texture(ruis, P.xz / 2.3).b) * step(.72, texture(ruis, P.xz / 5.9 + oog.xz / 90.).b) * smoothstep(.14, .04, pm) * 1.4 * sch * (1. - bos);
  vec3 kl = beeld(al * licht + zonK * glans);
  // ---- de kleur van de piste komt over het licht heen, anders zie je in de schaduw geen verschil tussen blauw en zwart
  float lum = .55 + .45 * clamp(schijn * zd * 1.2 + .25, 0., 1.); vec3 pv = pow(pk, vec3(1. / 2.2)) * lum + .03;
  if (kies) { float ring = wit; kl = mix(kl, vec3(.07), ring); kl = mix(kl, vec3(1., .78, .17), max(kleurig, baan * mix(.30, .9, smoothstep(.5, 3., pm)))); } else { kl = mix(kl, vec3(.97, .98, 1.) * mix(.84, 1., lum), wit * .92); kl = mix(kl, pv, kleurig); }
  kl = waas(kl, P); float weg = smoothstep(0., 1., clamp(min(rn.x, rn.y), 0., 1.)); uit = vec4(mix(verK, kl, weg), 1.);
}`;

// ---------- lucht ----------
export const VLAK_V = `#version 300 es
out vec2 uv; void main() { uv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.); gl_Position = vec4(uv * 2. - 1., 1., 1.); }`;
export const LUCHT_F = KOP + `
in vec2 uv; out vec4 uit; uniform mat4 iVP; uniform vec3 zon, zonL, topK, verK; uniform float dek; uniform sampler2D ruis; uniform vec2 drift;
void main() {
  vec4 v = iVP * vec4(uv * 2. - 1., 1., 1.); vec3 d = normalize(v.xyz / v.w - oog); float h = max(d.y, 0.); vec3 k = mix(verK, topK, 1. - exp(-h * 5.));
  float s = max(dot(d, zon), 0.); vec2 q = d.xz / (h + .12) * .35 + drift / 60000.; float n = texture(ruis, q).r * .65 + texture(ruis, q * 2.7).g * .35, w = smoothstep(1. - dek - .12, 1. - dek + .22, n) * smoothstep(.0, .10, h) * step(.02, dek);
  k = mix(k, mix(vec3(.80, .83, .87), vec3(.97), n), w * .85); float vrij = 1. - max(w, smoothstep(.75, .98, dek)); k += zonL * (pow(s, 1800.) * 3. * vrij + (pow(s, 60.) * .28 + pow(s, 7.) * .16) * (1. - .85 * dek)) * step(0., zon.y);
  uit = vec4(k, 1.);
}`;

// ---------- bomen, huizen, masten, kabels en stoeltjes ----------
export const KLEUR_F = KOP + LICHT + `
in vec3 kl; in vec3 P; out vec4 uit; void main() { uit = vec4(waas(kl, P), 1.); }`;
// Bomen staan waar de satelliet bos zag. Elke boom is een plaatje van een spar (boomPlaat in berg3d.js) dat naar je toe draait, met zon van de goede kant. Hoe verder weg, hoe minder en hoe groter: van ver neemt het donkere dek van het terrein het over
export const BOOM_V = KOP + HOOGTE + LICHT + `
layout(location=0) in vec4 p; layout(location=1) in vec4 b; uniform mat4 VP; uniform vec2 blok, kijk; uniform float blokM, aantal, kaal, bosver; uniform sampler2D sK; out vec3 P; out vec3 uv; out vec4 re; out float bol, af; flat out vec3 v;
void main() {
  vec2 w = blok + b.xy * blokM; float h = hoogBij(w), d = distance(vec3(w.x, h, w.y), oog), r = float(gl_InstanceID) / aantal, deel = min(1., bosver / d) * smoothstep(5200., 4000., d), s = smoothstep(0., .08, deel - r), j = fract(b.w * 37.);
  float m = mix(6., 29., pow(b.z * .75 + j * .25, .9)) * mix(1., .55, smoothstep(1650., 2000., h)) * mix(1.45, 1., min(1., bosver / d)) * s; vec2 n = kaal > .5 ? kijk : normalize(oog.xz - w + 1e-4), q = vec2(n.y, -n.x);
  float st = kaal > .5 ? 0. : clamp((oog.y - h) / d, 0., 1.), om = fract(b.w * 5.) < .5 ? 1. : -1., br = mix(.34, .60, fract(b.w * 17.));
  vec3 ops = vec3(q.x, 0., q.y) * p.x * m * br + vec3(-n.x * st * .45, 0., -n.y * st * .45) * p.y * m; P = vec3(w.x, h - .5 + p.y * m, w.y) + ops; af = -dot(ops.xz, zon.xz) / max(.05, dot(zon.xz, zon.xz)); uv = vec3((floor(fract(b.w * 11.) * 4.) + .5 + p.x * om) / 4., 1. - p.y, p.y); re = vec4(q, n); bol = p.x * om;
  v = vec3(j * .98 * om, fract(b.w * 23.), kaal > .5 ? 1. : textureLod(sK, weerPlek(w), 0.).r * zonDoor(vec3(w.x, h, w.y))); gl_Position = VP * vec4(P, 1.);
}`;
export const BOOM_F = KOP + LICHT + `
in vec3 P; in vec3 uv; in vec4 re; in float bol, af; flat in vec3 v; out vec4 uit; uniform sampler2D boomT;
void main() {                                                                            // boomT: hoe licht de tak is, rijp op de tak, naar links of rechts, en of er iets zit
  vec4 t = texture(boomT, uv.xy); if (t.a < .28) discard; float om = sign(v.x + 1e-6), nx = clamp(bol * om / (.40 * (1. - uv.z) + .05), -1., 1.) * .85 + (t.b - .5) * .5 * om; vec3 N = normalize(vec3(re.x * nx + re.z * sqrt(max(.1, 1. - nx * nx)) * .8, .45 + .3 * t.r, re.y * nx + re.w * sqrt(max(.1, 1. - nx * nx)) * .8)), zie = normalize(P - oog);
  float schijn = v.z * schim(P + zon * (max(af, 0.) + 1.8)), tegen = pow(max(dot(zie, zon), 0.), 5.), kom = max(dot(N, zon) * .72 + .28, 0.);
  vec3 al = mix(vec3(.013, .026, .017), mix(vec3(.058, .088, .036), vec3(.125, .116, .038), abs(v.x)), t.r * t.r) * mix(.75, 1.25, v.y); al = mix(al, vec3(.66, .71, .78), t.g * mix(.15, .75, v.y));
  vec3 l = zonK * schijn * (kom + tegen * .9 * t.r) + luchtK * mix(.28, 1.05, uv.z * .8 + .2 * t.r); uit = vec4(waas(beeld(al * l), P), smoothstep(.28, .55, t.a));
}`;
// hetzelfde plaatje, maar alleen de vorm: voor de schaduw
export const SCHIM_F = KOP + `in vec3 uv; out vec4 uit; uniform sampler2D boomT; void main() { if (texture(boomT, uv.xy).a < .35) discard; uit = vec4(1.); }`;
// Eén vorm voor alles met muren en een dak: huizen, hutten, stations, masten en palen
export const BLOK_V = KOP + HOOGTE + LICHT + `
layout(location=0) in vec4 p; layout(location=1) in vec4 b; layout(location=2) in vec4 m; layout(location=3) in vec4 k1; layout(location=4) in vec4 k2; uniform mat4 VP; uniform float mpp; uniform sampler2D sK; out vec3 P, al, lok; out float sch; flat out vec4 mt;
void main() {                                                                            // b: plek (x, hoogte boven de grond, z) en draaiing, m: breed, hoog, diep en nok
  vec2 w = b.xz; float h = hoogBij(w), d = distance(vec3(w.x, h, w.y), oog), g = k1.a > 0. ? clamp(k1.a * 255. * d * mpp / m.x, 1., 3.5) : 1.;                                     // k1.a: hoeveel punten breed hij minstens is, zodat een hut niet verdwijnt
  float dak = step(.9, p.w), over = dak * step(.01, m.w) * .14; vec3 q = vec3(p.x * (1. + over), p.y, p.z * (1. + over)) * m.xyz * (m.w > 0. ? vec3(g) : vec3(g, 1., g)); q.y += (fract(p.w) * 4. - over * step(.4, abs(p.z))) * m.w * g;
  float a = b.w; q.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.xz; P = vec3(w.x, h + b.y, w.y) + q; al = dak > .5 ? k2.rgb : k1.rgb; lok = p.xyz * m.xyz; mt = vec4(m.xyz, dak > .5 ? 0. : m.w); sch = textureLod(sK, weerPlek(w), 0.).r * zonDoor(vec3(w.x, h, w.y)); gl_Position = VP * vec4(P, 1.);
}`;
export const BLOK_F = KOP + LICHT + `
in vec3 P, al, lok; in float sch; flat in vec4 mt; out vec4 uit; uniform float mpp;
void main() {
  vec3 N = normalize(cross(dFdx(P), dFdy(P))); if (dot(N, oog - P) < 0.) N = -N; vec3 a = al * al; float pm = distance(P, oog) * mpp, fijn = smoothstep(.45, .12, pm);
  if (mt.w > 0. && fijn > 0.) {                                                          // een muur: stenen voet, planken en ramen
    bool x = abs(lok.x) > mt.x * .5 - .02; float u = x ? lok.z : lok.x, L = x ? mt.z : mt.x, n = max(1., floor((L - 1.2) / 2.5)), q = (u / (L - 1.2) + .5) * n, w = (abs(fract(q) - .5)) * (L - 1.2) / n, v = lok.y - 1.; float r = mod(v, 2.7), laag = step(0., v) * step(v, mt.y - 1.1) * step(0., q) * step(q, n);
    vec3 b = mix(a * (.82 + .18 * smoothstep(.0, .04, abs(fract(lok.y / .22) - .5) * .22)), vec3(.30, .29, .28), step(lok.y, 1.5)); b = mix(b, vec3(.55, .52, .47), laag * step(w, .68) * step(abs(r - 1.35), .80)); b = mix(b, vec3(.035, .05, .07), laag * step(w, .56) * step(abs(r - 1.35), .68) * step(.05, w)); a = mix(a, b, fijn);
  }
  uit = vec4(waas(beeld(a * (zonK * max(dot(N, zon), 0.) * sch * schim(P + zon * 3. + N * .5) + luchtK * (.6 + .4 * N.y))), P), 1.);
}`;
// Kabels: linten die altijd naar je toe gekeerd zijn, minstens zo breed als nodig om ze te zien
export const KABEL_V = KOP + `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 k; uniform mat4 VP; uniform vec2 maat; uniform float mpp; uniform vec2 dikte; out float zij, langs, half_; out vec4 kl; out vec3 P;
void main() {
  vec4 A = VP * vec4(a.xyz, 1.), B = VP * vec4(b.xyz, 1.); float n = 1.; if (A.w < n) A = mix(A, B, (n - A.w) / (B.w - A.w)); if (B.w < n) B = mix(B, A, (n - B.w) / (A.w - B.w));
  float e = float(gl_VertexID >> 1), s = float(gl_VertexID & 1) * 2. - 1.; vec4 Q = mix(A, B, e); vec2 r = (B.xy / B.w - A.xy / A.w) * maat; r = length(r) > 1e-4 ? normalize(r) : vec2(1., 0.); P = mix(a.xyz, b.xyz, e); float pm = distance(P, oog) * mpp;
  half_ = max(dikte.x / pm, dikte.y) * .5; zij = s * (half_ + 1.); Q.xy += vec2(-r.y, r.x) * zij * 2. / maat * Q.w; Q.z -= .00004 * Q.w; langs = mix(a.w, b.w, e) / max(pm, .4); kl = k; gl_Position = Q; if (A.w <= n && B.w <= n) gl_Position = vec4(2., 2., 2., 1.);
}`;
export const KABEL_F = KOP + LICHT + `
in float zij, langs, half_; in vec4 kl; in vec3 P; out vec4 uit; uniform float mpp, ver;
void main() { float a = smoothstep(half_ + .8, half_ - .3, abs(zij)), pm = distance(P, oog) * mpp; a *= ver > .5 ? smoothstep(.5, 1.6, pm) : 1.; if (kl.a < .7) a *= step(.42, fract(langs / 13.)); uit = vec4(waas(kl.rgb, P), a); if (a < .02) discard; }`;
// Stoeltjes en cabines rijden over het pad van de lift: heen aan de ene kant, terug aan de andere. Stil als hij niet open is
export const BAK_V = KOP + LICHT + `
layout(location=0) in vec4 p; layout(location=1) in vec4 v; layout(location=2) in vec4 k; uniform mat4 VP; uniform sampler2D pad, sK; uniform float mpp; out vec3 P, al, lok; out float sch; flat out vec4 mt;                     // v: begin van het pad, lengte in stappen, plek in de ronde, snelheid. k: kleur en soort
vec3 op(float s) { int i = int(floor(s)), a = int(v.x); vec3 x = texelFetch(pad, ivec2((a + i) & 1023, (a + i) >> 10), 0).xyz, y = texelFetch(pad, ivec2((a + i + 1) & 1023, (a + i + 1) >> 10), 0).xyz; return mix(x, y, s - floor(s)); }
void main() {
  float L = v.y, r = fract(v.z + tijd * v.w / (2. * L)) * 2., heen = step(r, 1.), s = clamp((heen > .5 ? r : 2. - r) * L, 0., L - .001), s2 = clamp(s, .5, L - .5); vec3 c = op(s), dr = op(s2 + .499) - op(s2 - .499); vec2 t = normalize(dr.xz + 1e-5), n = vec2(-t.y, t.x);
  float d = distance(c, oog), pm = d * mpp; int srt = int(k.a * 255. + .5); float g = clamp(pm * 5. / 2.6, 1., 3.2), kant = srt == 2 ? 3.4 : srt == 3 ? 1.5 : 3.; int del = int(p.w + .5); bool mee = srt == 2 ? del < 3 : srt == 3 ? del == 3 || del == 4 : del > 4;
  vec3 q = p.xyz * g; P = c + vec3(n.x, 0., n.y) * (heen > .5 ? kant : -kant) + vec3(t.x * q.x + n.x * q.z, q.y, t.y * q.x + n.y * q.z); al = del == 1 ? vec3(.12, .16, .20) : del == 0 || del == 3 || del == 5 ? vec3(.32) : k.rgb;
  lok = vec3(0.); mt = vec4(0.); sch = textureLod(sK, weerPlek(c.xz), 0.).r * zonDoor(c); gl_Position = !mee || pm > 2.4 ? vec4(2., 2., 2., 1.) : VP * vec4(P, 1.);
}`;

// ---------- wolken, sneeuw en regen ----------
export const DIEP_F = `#version 300 es
precision mediump float; out vec4 uit; void main() { uit = vec4(1.); }`;
// Loop langs de straal van oog tot berg en tel op hoeveel wolk en vallende sneeuw je tegenkomt. Kijk je van onderaf, dan is het dek een plafond. Kijk je van boven (snij), dan zie je de wolk alleen waar hij de berg raakt: anders lag er een witte deken over alles, en hoe dik die is weet niemand
export const WOLK_F = KOP + HOOGTE + LICHT + `
in vec2 uv; out vec4 uit; uniform mat4 iVP; uniform sampler2D diep; uniform vec3 band, zonL; uniform float valt, straal; const int N = 26;
void main() {
  float z = textureLod(diep, uv, 0.).r; vec4 v = iVP * vec4(vec3(uv, z) * 2. - 1., 1.); vec3 P = v.xyz / v.w, r = P - oog; float D = length(r); r /= D; if (z > .999999) D = 45000.;
  vec2 s = (band.xy - oog.y) / (abs(r.y) < 1e-4 ? 1e-4 : r.y); float a = max(min(s.x, s.y), 0.), b = min(min(max(s.x, s.y), D), 45000.); uit = vec4(0.); if (b <= a) return; b = min(b, a + 16000.);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), T = 1., st = (b - a) / float(N), vol = 0.; vec3 L = vec3(0.);
  for (int i = 0; i < N; i++) {
    vec3 p = oog + r * (a + (float(i) + j) * st); vec4 q = textureLod(neer, clamp(weerPlek(p.xz), 0., 1.), 0.); float bas = q.b * 4000., dn = 0., c = wolkD(p), hg = 0.;
    if (c > 0.) { float g = p.y - hoogBij(p.xz); dn = c * mix(.0085, .0034 * (1. - smoothstep(70., 330., g)), q.b < .99 && p.y > bas - 350. ? snij : 0.); }
    float sn = valt > 0. && p.y < bas + 60. ? clamp(q.r * 2.2, 0., 1.) * .00020 * (.2 + 1.6 * texture(ruis, vec2(dot(p.xz, vec2(.8, .6)) / 900., p.y / 5200. + tijd * .035)).g) : 0.;
    if (straal > 0. && p.y < 2900.) vol += T * zonDoor(p) * st;
    if (dn + sn < 1e-6) continue; float zv = 0., bv = 1.; if (dn > 0.) { zv = zonDoor(p + vec3(0., 400., 0.)); if (zv > .01) zv *= exp(-2.6 * wolkD(p + zon * 170.)); bv = exp(-1.5 * wolkD(p + vec3(0., 130., 0.))); } vec3 kl = luchtK * mix(.62, 1.55, bv) * mix(.70, 1.22, textureLod(ruis3, vec3(p.x - drift.x, p.y * 1.5, p.z - drift.y) / 5200., 0.).r) + zonK * .26 * zv; kl = mix(kl, luchtK * .95, sn / (dn + sn));
    float t = exp(-(dn + sn) * st); L += T * (1. - t) * kl; T *= t; if (T < .02) break;
  }
  float g = max(dot(r, zon), 0.), V = straal * (1. - exp(-vol / 9000.)) * (.30 + .9 * g * g * g); float A = 1. - T; if (A < .004) { uit = vec4(zonL * V, V * .35); return; } float ver = 1. - exp(-pow((a + .3 * (b - a)) / zichtver, 1.6)); vec3 k = mix(beeld(L / A), verK, ver); A = min(A, z > .999999 ? 1. : mix(.94, .80, snij)); uit = vec4(k * A + zonL * V, A + V * .35 * (1. - A));
}`;
export const PLAK_F = `#version 300 es
precision mediump float; uniform sampler2D wolkjes; in vec2 uv; out vec4 uit; void main() { vec2 e = .75 / vec2(textureSize(wolkjes, 0)); uit = .25 * (texture(wolkjes, uv + e) + texture(wolkjes, uv - e) + texture(wolkjes, uv + vec2(e.x, -e.y)) + texture(wolkjes, uv + vec2(-e.x, e.y))); }`;
// Vlokken en druppels: alleen waar het dan valt, en onder de sneeuwgrens regent het. Ze zijn groter en sneller dan echt, anders zie je ze niet
export const VLOK_V = KOP + LICHT + `
uniform mat4 VP; uniform vec3 mid; uniform vec2 doos, maat, waai; uniform float snel, punt; out vec2 q; out vec2 s;
float los(uint n) { n = (n << 13U) ^ n; n = n * (n * n * 15731U + 789221U) + 1376312589U; return float(n & 0x7fffffffU) / 2147483647.; }
void main() {
  uint i = uint(gl_InstanceID) * 4U + 7U; vec3 h = vec3(los(i), los(i + 1U), los(i + 2U)), B = vec3(doos.x, doos.y, doos.x), dr = vec3(waai.x, -1., waai.y) * (.75 + .5 * h.z); float k = los(i + 3U);
  vec3 w = h * B + dr * tijd * snel + vec3(sin(tijd * 1.1 + k * 40.), 0., cos(tijd * .9 + k * 31.)) * doos.x * .004, p = mid + (fract((w - mid) / B + .5) - .5) * B; vec4 n = textureLod(neer, clamp(weerPlek(p.xz), 0., 1.), 0.);
  float mm = n.r * 8., rg = p.y < n.g * 4000. ? 1. : 0.; bool aan = mm > .08 && k < clamp(.12 + mm * .42, 0., 1.) && p.y < 2700.;
  vec4 c = VP * vec4(p, 1.), e = VP * vec4(p - normalize(dr) * doos.x * .012, 1.); vec2 hoek = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float g = punt * mix(.6, 1.25, h.x * h.x) * clamp(doos.x * .7 / max(c.w, 1.), .7, 1.5); q = hoek; s = vec2(rg, 0.);
  vec2 as = normalize((e.xy / e.w - c.xy / c.w) * maat + 1e-4), dw = vec2(-as.y, as.x); vec2 o = rg > .5 ? as * hoek.y * g * 3.2 + dw * hoek.x * g * .42 : hoek * g; gl_Position = aan && c.w > 1. ? c + vec4(o * 2. / maat * c.w, 0., 0.) : vec4(2., 2., 2., 1.);
}`;
export const VLOK_F = `#version 300 es
precision mediump float; in vec2 q; in vec2 s; out vec4 uit;
void main() { if (s.x > .5) { float a = (1. - q.y * q.y) * (1. - q.x * q.x) * .75; uit = vec4(vec3(.42, .60, .84) * a, a); return; } float r = length(q), a = smoothstep(1., .72, r), w = smoothstep(.80, .52, r); uit = vec4(mix(vec3(.50, .58, .70), vec3(1.), w), 1.) * a * mix(.38, 1., w); }`;
