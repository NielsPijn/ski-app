"""Maakt data/net.json: het compacte skinetwerk voor de app.

Bron: SlopePlan open data (https://github.com/srgal/slopeplan-data), afgeleid van OpenStreetMap en OpenSkiData, ODbL 1.0.
Gebruik: python3 tools/build_data.py <map met flachau/terrain.json en flachau/pois.json>
"""
import json, math, re, sys
from collections import defaultdict
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / 'data' / 'net.json'
T = json.loads((SRC / 'flachau/terrain.json').read_text())
P = json.loads((SRC / 'flachau/pois.json').read_text())['pois']
de = lambda o: (o or {}).get('de') or (o or {}).get('en') or ''

# ---------- OSM-nummers -> officiële nummers ----------
# OSM gebruikt deels oude nummers. Links: (regex op ref, regex op naam, kleur of None).
# Rechts: (officieel nummer, korte naam, sleutels in LiftRadar als "naam#moeilijkheid"; één open sleutel = open).
E, I, Z = '#easy', '#intermediate', '#difficult'
NAMES = [
    (r'1$', r'Hermann', None, '1', 'Hermann Maier', ['1 Hermann Maier Weltcupstrecke (Abfahrt Starjet 1)' + I]),
    (r'2$', r'starjet 2', None, '2', 'Skiweg Starjet 2', ['2 Abfahrt Skiweg (Starjet 2 Bergstation bis Spacejet 2 Talstation)' + E]),
    (r'3$', r'starjet 3', None, '3', 'Starjet 3', ['3 Abfahrt Starjet 3' + I]),
    (r'4$', r'achterjet', None, '4', 'Achterjet', ['4 Abfahrt Achterjet' + I]),
    (r'4a$', r'achterjet', None, '4a', 'Achterjet naar Starjet 2', []),
    (r'5$', r'spacejet 1', None, '5', 'Spacejet 1', ['5 Abfahrt Spacejet 1' + I]),
    (r'5a$', r'Zeitmess', None, '5a', 'Zeitmessstrecke', ['5a Zeitmessstrecke' + I]),
    (r'6$', r'spacejet 2', None, '6', 'Spacejet 2', ['6 Abfahrt Spacejet 2' + I, '6a Abfahrt Spacejet 2' + I]),
    (r'[78]$', r'spacejet 3', None, '7', 'Spacejet 3', ['7 Abfahrt Spacejet 3 (rechts)' + I, '7a Abfahrt Spacejet 3 (links)' + I]),
    (r'16$', r'Flying Mozart', None, '16', 'Flying Mozart Talabfahrt', ['16 Flying Mozart Talabfahrt' + I]),
    (r'16a$', r'', None, '16a', 'Hintere Widmoos', ['16a Hintere Widmoos' + I]),
    (r'(16b|32b)$', r'Vordere Widmoos', None, '16b', 'Vordere Widmoos', ['16b Vordere Widmoos - FIS Strecke' + I]),
    (r'(17|33)$', r'^Abfahrt Flying Mozart', None, '17', 'Flying Mozart', ['17 Abfahrt Flying Mozart' + I]),
    (r'18$', r'', None, '18a', 'Oefenpiste Flying Mozart', ['18a Übungshang Flying Mozart' + E]),
    (r'18b$', r'', None, '18b', 'Bergschlepplift', ['18b Bergschleppliftabfahrt' + E]),
    (r'43$', r'', None, '18c', 'Egglift', ['18c Eggliftabfahrt' + E]),
    (r'21$', r'Kühberg', None, '21', 'Kühberg Talabfahrt', ['21 Kühberg Talabfahrt' + I]),
    (r'21a$', r'Vierer', None, '22', 'Vierer Abfahrt', ['22 Vierer Abfahrt' + I]),
    (r'22$', r'Grafenberg', None, '22', 'Grafenberg', ['22 Grafenberg Abfahrt 1' + I]),
    (r'23a$', r'', None, '23b', 'Oefenpiste Grafenberg', ['23b Übungshang Grafenberg' + E]),
    (r'24$', r'Hachau', None, '24', 'Hachau', ['24 Hachau Abfahrt' + E]),
    (r'24$', r'Skiweg Sonntagskogel', None, '24', 'Skiweg Sonntagskogel', ['24 Hachau Abfahrt' + E, '25a Skiweg Sonntagskogel' + E]),
    (r'25a$', r'Skiweg Sonntagskogel', None, '25a', 'Skiweg Sonntagskogel', ['25a Skiweg Sonntagskogel' + E]),
    (r'24a$', r'Mulde', None, '14', 'Steilhang Mulde', ['14 Steilhang Mulde' + Z]),
    (r'24b$', r'Kamm', None, '14', 'Kammabfahrt', ['14 Kammabfahrt' + I]),
    (r'25b$', r'Top Liner', None, '14', 'Skiweg Topliner', ['14 Skiweg Topliner' + E]),
    (r'25$', r'Steilhang', None, '25', 'Spathkogel Steilhang', ['25 Spathkogel Steilhang' + Z]),
    (r'25$', r'Spathkogel', None, '25', 'Spathkogel', ['25 Spathkogel' + I]),
    (r'25$', r'Sonntagskogel I$', None, '25', 'Sonntagskogel 1', ['25 Sonntagskogel 1' + E]),
    (r'25a$', r'Kogelalm', None, '15', 'Kogelalm', ['15 Kogelalmabfahrt' + I]),
    (r'25c$', r'Gift', None, '15', 'Giftabfahrt', ['15 Giftabfahrt' + Z]),
    (r'26$', r'', None, '26', 'Sonntagskogel 2', ['26 Sonntagskogel 2' + I]),
    (r'30$', r'Rote 8er', None, '11', 'Rote 8er Talabfahrt', ['11 Rote 8er Talabfahrt' + E]),
    (r'30b$', r'Rote 8er', None, '11', 'Rote 8er Talabfahrt', ['11 Skiweg Rote 8er' + I, '11 Rote 8er Talabfahrt' + E]),
    (r'31$', r'Rote 8er', None, '12', 'Rote 8er', ['12 Abfahrt Rote 8er' + I]),
    (r'31b$', r'Rote 8er', None, '12', 'Skiweg Rote 8er', ['12 Skiweg Rote 8er' + E]),
    (r'50a, 30$', r'Habergeiss', None, '30', 'Habergeiss-Ritt', ['30 Habergeiss-Ritt' + Z]),
    (r'.*30$', r'Sonntagskogel', None, '30', 'Sonntagskogel', ['30 Sonntagskogel' + I]),
    (r'31$', r'Funpark', None, '31', 'Funpark Hirschkogel', []),
    (r'31$', r'Hirschkogel - rote', None, '31', 'Hirschkogel rood', ['31 Hirschkogel' + I]),
    (r'.*31$', r'Hirschkogel', 'blue', '31', 'Hirschkogel blauw', ['31 Hirschkogel' + E]),
    (r'32a$', r'', None, '32a', 'Schlangengrube', ['32a Schlangengrube' + Z]),
    (r'55a, 32$', r'', None, '32', 'Stegbach', ['32 Stegbach Abfahrt' + Z]),
    (r'33$', r'Hexenschuss', None, '33', 'Hexenschuss', ['33 Hexenschuss' + Z]),
    (r'33$', r'', None, '33', 'Einfahrt Kessel', ['33 Einfahrt Kessel' + E]),
    (r'34$', r'Skiweg Buchau', None, '34', 'Buchau Skiweg', ['34 Buchau Skiweg' + E]),
    (r'34, 37a$', r'', None, '34', 'Buchau Skiweg', ['34 Buchau Skiweg' + E]),
    (r'34$', r'Skiweg Kreistenalm', None, '34', 'Buchau', ['34 Buchau Skiweg' + E, '34 Buchau Abfahrt' + I]),
    (r'34$', r'', 'blue', '34', 'Buchau', ['34 Buchau Skiweg' + E, '34 Buchau Abfahrt' + I]),
    (r'34a?$', r'', None, '34', 'Buchau Abfahrt', ['34 Buchau Abfahrt' + I]),
    (r'35$', r'rote', None, '35', 'Obergass rood', ['35 Obergass' + I]),
    (r'35$', r'blaue', None, '35', 'Obergass blauw', ['35 Obergass' + E]),
    (r'$', r'^Speed Check$', None, '35', 'Obergass rood', ['35 Obergass' + I]),
    (r'36$', r'', 'blue', '36', 'Talabfahrt Alpendorf', ['36 Talabfahrt Alpendorf' + E]),
    (r'36$', r'', 'red', '36', 'Talabfahrt Alpendorf rood', ['36 Talabfahrt Alpendorf' + I]),
    (r'37a$', r'', None, '37a', 'Oefenpiste Kreisten', ['37a Übungshang Kreisten' + E]),
    (r'45$', r'', None, '13c', 'Oefenpiste Edelweiss', ['13c Übungshang Edelweiss' + E]),
    (r'46$', r'', None, '13a', 'Wagrainis Winterwelt', ['13a Wagrainis Übungshang' + E]),
    (r'57, 35a$', r'', None, '35a', 'Oefenpiste Obergass', ['35a Übungshang Obergass' + E]),
    (r'57, 35b$', r'', None, '35b', 'Oefenpiste Obergass', ['35b Übungshang Obergass' + E]),
    (r'$', r'^Link$', None, '10', 'Verbinding Panorama Link', ['10 Verbindung Panorama Link – Achterjet' + E]),
]
# Namen van liften in LiftRadar, waar ze afwijken van OSM
LIFT_KEYS = {
    'Sonntagskogelbahn I': 'Sonntagskogelbahn 1', 'Sonntagskogelbahn II': 'Sonntagskogelbahn 2', 'Sonntagskogelbahn III': 'Sonntagskogelbahn 3',
    'Grafenbergbahn 1': '21 Grafenbergbahn 1', 'Grafenbergbahn 2': '22 Grafenbergbahn 2', 'Grafenberglift': '23a Schlepplift Grafenberg',
    'Hachau-Bahn': '6er Sesselbahn Hachau', 'G-Link Wagrain': '20 G-LINK Wagrain (130 Personen)', 'Hahnbaumlift': '65 SL Hahnbaum',
    'Stegbachlift': '32 Stegbachlift', 'Lacknerlift': '5a SL Lackner', 'Dinojet': 'Dinojet TL', 'Kogelalmbahn': '15 Kogelalmbahn',
    'Top Liner': '14 Topliner - Mulde', 'Flying Mozart I': 'Seilbahn Flying Mozart 1', 'Flying Mozart II': 'Seilbahn Flying Mozart 2',
    'Rote 8er I': 'Rote 8er Gondel 1', 'Rote 8er II': 'Rote 8er Gondel 2',
}
SHOW = {'Sonntagskogelbahn I': 'Sonntagskogelbahn 1', 'Sonntagskogelbahn II': 'Sonntagskogelbahn 2', 'Sonntagskogelbahn III': 'Sonntagskogelbahn 3',
        'Flying Mozart I': 'Flying Mozart 1', 'Flying Mozart II': 'Flying Mozart 2', 'Rote 8er I': 'Rote 8er 1', 'Rote 8er II': 'Rote 8er 2',
        'Alpendorf Gondelbahn': 'Gondel Alpendorf', 'G-Link Wagrain': 'G-Link', 'Hachau-Bahn': 'Hachaubahn', 'Top Liner': 'Topliner'}
TYPE = {'chairlift': 'stoel', 'gondola': 'gondel', 'cable-car': 'gondel', 't-bar': 'sleep', 'platter': 'sleep'}
# Rijdt volgens OSM maar één kant op, maar is een verbindingsbaan die in beide richtingen personen vervoert
BOTH = {'Panorama Link'}
# Tikfout in OSM: 32200 personen per uur
CAP_FIX = {'Sonntagskogelbahn II': 3220}

# Openingstijd in minuten na middernacht, waar die bekend is (skiamade.com en snow-space.com, winter 2026/27)
OPENS = {'Alpendorf Gondelbahn': 480, 'Achterjet': 480, 'Grafenbergbahn 1': 480, 'Grafenbergbahn 2': 480, 'Gernkogelbahn': 510, 'Obergassalmbahn': 510,
         'Buchaubahn': 540, 'Hirschkogelbahn': 540, 'Strassalmbahn': 540, 'Sonntagskogelbahn III': 540, 'Stegbachlift': 540, 'Hahnbaumlift': 540}

# ---------- hutten: bediening en sfeer, alleen als een bron het zegt ----------
SK = 'skiresort.info'
RF = 'reisefunken.de (2020, bijgewerkt 2024)'
HUTS = {
    'Auhofalm': dict(svc='beide', src=SK, note='Bediende stube én zelfbediening'),
    'Lisa Alm': dict(svc='tafel', src=SK, note='Geen zelfbediening'),
    'Wagrainerhaus': dict(svc='tafel', src=RF, note='Vlees uit de smoker op het terras'),
    'Almstadl': dict(svc='tafel', src=RF, note='Zelfde kaart als het Wagrainerhaus'),
    'Straßalm': dict(svc='zelf', src=RF, note='Zelfbediening'),
    'Starchenstadl': dict(music=True, src='snow-space.com', note='Eten van eigen boerderij, live accordeon en trompet'),
    'Tenne, Apres ski & more': dict(music=True, src='OpenStreetMap', note='Après-ski'),
    'Almmonte Restaurant': dict(svc='tafel', music=True, src='skiresort.com', note='In het weekend een dj'),
    'Kuhstall': dict(music=True, src='skiresort.com', note='Après-ski met geregeld een dj'),
    'Hofstadl': dict(music=True, src='skiresort.com', note='Grote après-skitent'),
}
# Niet in OpenStreetMap, plek volgens de eigenaar: 300 m boven het middenstation van de Flying Mozart
EXTRA = [dict(nm='Auhofalm', no='17', station='Flying Mozart 1', up=300)]


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(47.32)))


idx, nodes = {}, []
for n in T['nodes']:
    lo, la, el = n['location']['coordinates']
    idx[n['id']] = len(nodes)
    nodes.append([round(la, 5), round(lo, 5), round(el)])

# Kleur: b(lauw), r(ood), z(wart). Wijkt OSM af van de officiële kleur, dan geldt de moeilijkste van de twee.
COLOR = {'blue': 'b', 'red': 'r', 'black': 'z'}
OFFICIAL = {'easy': 'b', 'intermediate': 'r', 'difficult': 'z'}
unmapped, trails = defaultdict(int), []
for t in T['trails']:
    ref, nm, d = t.get('ref') or '', de(t['name']), t['difficulty']
    for rr, rn, col, no, label, keys in NAMES:
        if re.match(rr, ref) and re.search(rn, nm) and (col is None or col == d):
            break
    else:
        no, label, keys = ref.split(', ')[-1], nm.split(',')[0], []
        unmapped[f'{ref}|{nm}|{d}'] += t['lengthM']
    c = COLOR[d]
    if len(keys) == 1:
        c = max(c, OFFICIAL[keys[0].split('#')[1]], key='brz'.index)
    trails.append(dict(id=t['id'].split('osd-')[-1], a=idx[t['fromNodeId']], b=idx[t['toNodeId']], len=t['lengthM'], d=c, no=no, nm=label, k=keys,
                       g=[[round(c[1], 5), round(c[0], 5)] for c in t['geometry']['coordinates']]))

lifts = []
for l in T['lifts']:
    nm, ty = de(l['name']), TYPE.get(l['type'])
    if not ty:
        continue                                   # loopbanden en touwliftjes
    s = [idx[i] for i in l['stationNodeIds']]
    vert = nodes[s[-1]][2] - nodes[s[0]][2]
    if ty == 'sleep' and vert < 150:
        continue                                   # oefenliftjes
    lifts.append(dict(nm=SHOW.get(nm, nm), k=LIFT_KEYS.get(nm, nm), ty=ty, s=s, min=round((l['rideDurationS'] or 420) / 60, 1),
                      cap=CAP_FIX.get(nm, l['capacityPerHour']), op=OPENS.get(nm, 510), both=bool(l['downhillRideAllowed'] or nm in BOTH),
                      g=[[round(c[1], 5), round(c[0], 5)] for c in l['geometry']['coordinates']]))

walks = [dict(a=idx[c['fromNodeId']], b=idx[c['toNodeId']], len=c['lengthM']) for c in T['connections'] if c['verified']]

huts, seen = [], []
for p in P:
    nm, lo, la = de(p['name']), *p['location']['coordinates']
    known = HUTS.get(nm)
    if p['category'] not in ('restaurant', 'bar', 'apres-ski', 'cafe') and not known:
        continue
    near = min(range(len(nodes)), key=lambda i: dist(nodes[i], (la, lo)))
    dt, tb = min(((min(dist(c, (la, lo)) for c in t['g']), i) for i, t in enumerate(trails)))
    if dt > 220 or any(dist((la, lo), s[1]) < 40 and (s[0][:6] == nm[:6]) for s in seen):
        continue
    seen.append((nm, (la, lo)))
    oh = (p.get('openingHours') or {}).get('raw') or None
    k = known or {}
    huts.append(dict(nm=nm.replace('ß', 'ss') if nm == 'Straßalm' else nm, lat=round(la, 5), lon=round(lo, 5), t=tb, off=round(dt), n=near,
                     bar=p['category'] in ('bar', 'apres-ski'), svc=k.get('svc'), music=k.get('music') or p['category'] == 'apres-ski' or None,
                     note=k.get('note'), src=k.get('src'), oh=oh, web=p.get('website')))

for x in EXTRA:
    st = next(l['s'][-1] for l in lifts if l['nm'] == x['station'])
    ti = next(i for i, t in enumerate(trails) if t['no'] == x['no'] and t['b'] == st)
    left, g = x['up'], trails[ti]['g'][::-1]
    for a, b in zip(g, g[1:]):
        if left <= dist(a, b):
            f = left / dist(a, b); pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; break
        left -= dist(a, b)
    else:
        pt = g[-1]
    k = HUTS[x['nm']]
    huts.append(dict(nm=x['nm'], lat=round(pt[0], 5), lon=round(pt[1], 5), t=ti, off=0, n=st, bar=False, svc=k['svc'], music=None, note=k['note'], src=k['src'], oh=None, web=None, about=True))

base = {de(v['name']).replace('St. Johann-', ''): [idx[i] for i in v['baseNodeIds']] for v in T['villages']}
out = dict(v=1, data=T['version'], licence='ODbL 1.0', src='© OpenStreetMap contributors, OpenSkiData, via SlopePlan open data',
           nodes=nodes, trails=trails, lifts=lifts, walks=walks, huts=huts, base=base)
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print(f'{OUT.name}: {OUT.stat().st_size // 1024} kB, {len(nodes)} knopen, {len(trails)} pistestukken, {len(lifts)} liften, {len(huts)} hutten')
print('zonder officiële naam:', {k: v for k, v in sorted(unmapped.items(), key=lambda x: -x[1])[:30]})
