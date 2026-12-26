"""Maakt data/net.json: het compacte skinetwerk voor de app.

Bron: SlopePlan open data (https://github.com/srgal/slopeplan-data), afgeleid van OpenStreetMap en OpenSkiData, ODbL 1.0.
Gebruik: python3 tools/build_data.py <map met flachau/terrain.json en flachau/pois.json>
"""
import hashlib, json, math, re, sys
from collections import defaultdict
from pathlib import Path

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / 'data' / 'net.json'
T = json.loads((SRC / 'flachau/terrain.json').read_text())
P = json.loads((SRC / 'flachau/pois.json').read_text())['pois']
de = lambda o: (o or {}).get('de') or (o or {}).get('en') or ''

# ---------- OSM-nummers -> officiële nummers ----------
# OSM gebruikt deels oude nummers. Links: (regex op ref, regex op naam, kleur of None).
# Rechts: (officieel nummer, korte naam, sleutels in LiftRadar als "naam#moeilijkheid").
# Meer sleutels = er lopen meer pistes over dit stuk, dus één open piste is genoeg. EENS(...) = we weten niet welke van
# de twee bedoeld is: alleen als ze hetzelfde zeggen geldt de status, anders is hij onbekend. 'lift:...' = volgt een lift.
# Vergeleken op 25-12-2026 met: pistekaart 2026/27 en www.snow-space.com/openlifts (nummer, kleur, lengte en hoogteverschil),
# Reality Map en lijst van www.shuttleberg.com. Zie de regressietest op de terugweg in test/core.test.mjs.
E, I, Z = '#easy', '#intermediate', '#difficult'
class EENS(list):
    def __init__(self, *k): super().__init__(k)
SKIWEG = '2 Abfahrt Skiweg (Starjet 2 Bergstation bis Spacejet 2 Talstation)' + E      # op de kaart blauw L
STARJET2 = 'L Abfahrt Starjet 2' + E                                                   # op de kaart rood 2
NAMES = [
    (r'1$', r'Hermann', None, '1', 'Hermann Maier', ['1 Hermann Maier Weltcupstrecke (Abfahrt Starjet 1)' + I]),
    (r'2$', r'starjet 2', None, 'L', 'Skiweg', [SKIWEG]),
    (r'3$', r'starjet 3', None, '3', 'Starjet 3', ['3 Abfahrt Starjet 3' + I]),
    (r'4$', r'achterjet', None, '4', 'Achterjet', ['4 Abfahrt Achterjet' + I]),
    (r'4a$', r'achterjet', None, '2', 'Starjet 2', EENS(STARJET2, SKIWEG)),
    (r'4b$', r'starjet - spacejet', None, 'L', 'Waldgasthof naar Achterjet', ['4a Verbindungsabfahrt (Waldgasthof - Abfahrt Achterjet)' + E]),
    (r'$', r'^Zum StarJet 2$', None, 'L', 'Skiweg naar Starjet 2', EENS(STARJET2, SKIWEG)),
    (r'5$', r'spacejet 1', None, '5', 'Spacejet 1', ['5 Abfahrt Spacejet 1' + I]),
    (r'5a$', r'Zeitmess', None, '5a', 'Zeitmessstrecke', ['5a Zeitmessstrecke' + I]),
    (r'6$', r'spacejet 2', None, '6', 'Spacejet 2', ['6 Abfahrt Spacejet 2' + I, '6a Abfahrt Spacejet 2' + I]),
    (r'7$', r'spacejet 3', None, '7a', 'Spacejet 3 links', ['7a Abfahrt Spacejet 3 (links)' + I]),
    (r'8$', r'spacejet 3', None, '7', 'Spacejet 3 rechts', ['7 Abfahrt Spacejet 3 (rechts)' + I]),
    (r'16$', r'Flying Mozart', None, '16', 'Flying Mozart Talabfahrt', ['16 Flying Mozart Talabfahrt' + I]),
    (r'16a$', r'', None, '16a', 'Hintere Widmoos', ['16a Hintere Widmoos' + I]),
    (r'(16b|32b)$', r'Vordere Widmoos', None, '16b', 'Vordere Widmoos', ['16b Vordere Widmoos - FIS Strecke' + I]),
    (r'(17|33)$', r'^Abfahrt Flying Mozart', None, '17', 'Flying Mozart', ['17 Abfahrt Flying Mozart' + I]),
    (r'18$', r'', None, '18a', 'Oefenpiste Flying Mozart', ['18a Übungshang Flying Mozart' + E]),
    (r'18b$', r'', None, '18b', 'Bergschlepplift', ['18b Bergschleppliftabfahrt' + E]),
    (r'43$', r'', None, '18c', 'Egglift', ['18c Eggliftabfahrt' + E]),
    (r'21$', r'Kühberg', None, '21', 'Kühberg Talabfahrt', ['21 Kühberg Talabfahrt' + I]),
    (r'21a$', r'Vierer', None, '21a', 'Vierer Abfahrt', ['22 Vierer Abfahrt' + I]),
    (r'22$', r'Grafenberg', None, '22', 'Grafenberg', ['22 Grafenberg Abfahrt 1' + I]),
    (r'23a$', r'', None, '23b', 'Oefenpiste Grafenberg', ['23b Übungshang Grafenberg' + E]),
    (r'24$', r'Hachau', None, '24', 'Hachau', ['24 Hachau Abfahrt' + E]),
    (r'24$', r'Skiweg Sonntagskogel', None, '24', 'Hachau naar Sonntagskogel', ['24 Hachau Abfahrt' + E]),
    (r'25a$', r'Skiweg Sonntagskogel', None, '25a', 'Skiweg Sonntagskogel', ['25a Skiweg Sonntagskogel' + E]),
    (r'24a$', r'Mulde', None, '14', 'Steilhang Mulde', ['14 Steilhang Mulde' + Z]),
    (r'24b$', r'Kamm', None, '14', 'Kammabfahrt', ['14 Kammabfahrt' + I]),
    (r'25b$', r'Top Liner', None, '15', 'Skiweg Topliner', ['14 Skiweg Topliner' + E]),
    (r'25$', r'Steilhang', None, '25', 'Spathkogel Steilhang', ['25 Spathkogel Steilhang' + Z]),
    (r'25$', r'Spathkogel', None, '25', 'Spathkogel', ['25 Spathkogel' + I]),
    (r'25$', r'Sonntagskogel I$', None, '25', 'Sonntagskogel 1', ['25 Sonntagskogel 1' + E]),
    (r'25a$', r'Kogelalm', None, '15', 'Kogelalm', ['15 Kogelalmabfahrt' + I]),
    (r'25c$', r'Gift', None, '15', 'Giftabfahrt', ['15 Giftabfahrt' + Z]),
    (r'26$', r'', None, '26', 'Sonntagskogel 2', ['26 Sonntagskogel 2' + I]),
    (r'30$', r'Rote 8er', None, '11a', 'Rote 8er blauw', ['11 Rote 8er Talabfahrt' + E]),
    (r'30b$', r'Rote 8er', None, '11', 'Rote 8er rood', ['11 Skiweg Rote 8er' + I]),
    (r'31$', r'Rote 8er', None, '12', 'Rote 8er', ['12 Abfahrt Rote 8er' + I]),
    (r'31b$', r'Rote 8er', None, '12', 'Skiweg Rote 8er', ['12 Skiweg Rote 8er' + I]),
    (r'50a, 30$', r'Habergeiss', None, '30', 'Habergeiss-Ritt', ['30 Habergeiss-Ritt' + Z]),
    (r'.*30$', r'Sonntagskogel', None, '30', 'Sonntagskogel', ['30 Sonntagskogel' + I]),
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
    (r'36$', r'', 'blue', '36', 'Talabfahrt Alpendorf blauw', ['36 Talabfahrt Alpendorf' + E]),
    (r'36$', r'', 'red', '36', 'Talabfahrt Alpendorf rood', ['36 Talabfahrt Alpendorf' + I]),
    (r'37a$', r'', None, '37a', 'Oefenpiste Kreisten', ['37a Übungshang Kreisten' + E]),
    (r'45$', r'', None, '13c', 'Oefenpiste Edelweiss', ['13c Übungshang Edelweiss' + E]),
    (r'46$', r'', None, '13a', 'Wagrainis Winterwelt', ['13a Wagrainis Übungshang' + E]),
    (r'57, 35a$', r'', None, '35a', 'Oefenpiste Obergass', ['35a Übungshang Obergass' + E]),
    (r'57, 35b$', r'', None, '35b', 'Oefenpiste Obergass', ['35b Übungshang Obergass' + E]),
    (r'$', r'^Link$', None, '10', 'Verbinding Panorama Link', ['10 Verbindung Panorama Link – Achterjet' + E]),
    (r'5$', r'Großunterbergabfahrt', None, '', 'Großunterberg', ['Großunterberg (Hahnbaum)' + E]),
    (r'6$', r'Übungshang Hahnbaum', None, '', 'Oefenpiste Hahnbaum', ['Übungshang Hubangerl (Hahnbaum)' + E]),
    # Shuttleberg: op de officiële kaart hebben de pistes geen nummers, alleen namen
    (r'k5$', r'Fürstwand', None, '', 'Schüttalm Piste', ['Schüttalm Piste' + I]),
    (r'k3$', r'Bubble', None, '', 'Bubble Piste', ['Bubble Piste' + I]),
    (r'k2$', r'Champion', None, '', 'Champion Piste', ['Champion Piste' + Z]),
    (r'k1$', r'Beginner', None, '', 'Beginners Area Kleinarl', ['Beginners Area Kleinarl' + E]),
    (r'E$', r'Family Run Kleinarl', None, '', 'Family Run Bubble', ['Family Run Bubble' + E]),
    (r'$', r'^Family Run Kleinarl', None, '', 'Family Run Champion', ['Family Run Champion' + E]),
    (r'f5$', r'Powder', 'red', '', 'Powder Piste', ['Powder Piste' + I]),
    (r'f5$', r'Powder', 'blue', '', 'Family Run Powder', ['Powder Piste' + I, 'Family Run Powder' + E]),
    (r'$', r'^Family Run Powder', None, '', 'Family Run Powder', ['Family Run Powder' + E]),
    (r'$', r'^Family Run Absolut', None, '', 'Family Run Absolut-Family', ['Family Run Absolut - Family' + E]),
    (r'$', r'^Family Run Sunshine', None, '', 'Family Run Sunshine', ['Family Run Sunshine' + E]),
    (r'f4$', r'Panorama', None, '', 'Panorama Piste', ['Panorama Piste' + E]),
    (r'f4$', r'Absolut', None, '', 'Absolut Piste', ['Absolut Piste' + I]),
    (r'f3$', r'Steilhang', None, '', 'Family Piste rood', ['Family Piste rot' + I]),
    (r'f3$', r'Family Piste', None, '', 'Family Piste blauw', ['Family Piste blau' + E]),
    (r'f2$', r'Sunshine', None, '', 'Sunshine Piste', ['Sunshine Piste' + I]),
    (r'f1$', r'Beginner', None, '', 'Beginners Area Flachauwinkl', ['Beginners Area Flachauwinkl' + E]),
]
# Losse stukken waar de regels hierboven niet kloppen, op het nummer dat SlopePlan aan het stuk geeft.
# Vooral stukken waar meer pistes over lopen. Hangt zo'n stuk aan één piste, dan knipt de app de weg naar huis ten onrechte door zodra
# die ene piste dicht is. Gevonden door steeds één piste te sluiten en te kijken wie er dan niet meer thuiskomt (zie de test).
# 'lift:...' staat ook bij overstappen: draait de volgende lift, dan kun je er vanaf het vorige bergstation komen.
S17, S16A, S16B = '17 Abfahrt Flying Mozart' + I, '16a Hintere Widmoos' + I, '16b Vordere Widmoos - FIS Strecke' + I
S3, S7, S7A, S10, S12 = '3 Abfahrt Starjet 3' + I, '7 Abfahrt Spacejet 3 (rechts)' + I, '7a Abfahrt Spacejet 3 (links)' + I, '10 Verbindung Panorama Link – Achterjet' + E, '12 Abfahrt Rote 8er' + I
S22, S24, S25, S25R, S25Z, S26 = '22 Grafenberg Abfahrt 1' + I, '24 Hachau Abfahrt' + E, '25 Sonntagskogel 1' + E, '25 Spathkogel' + I, '25 Spathkogel Steilhang' + Z, '26 Sonntagskogel 2' + I
S30, S30Z, S31, S31R, S33 = '30 Sonntagskogel' + I, '30 Habergeiss-Ritt' + Z, '31 Hirschkogel' + E, '31 Hirschkogel' + I, '33 Einfahrt Kessel' + E
S34R, S35, S35R, S36, S36R = '34 Buchau Abfahrt' + I, '35 Obergass' + E, '35 Obergass' + I, '36 Talabfahrt Alpendorf' + E, '36 Talabfahrt Alpendorf' + I
LUMB, SCHU, BUBB, POWD, SUNP, FROT = ('Lumberjack' + I, 'Schüttalm Piste' + I, 'Bubble Piste' + I, 'Powder Piste' + I, 'Sunshine Piste' + I, 'Family Piste rot' + I)
FBUB, FCHA, FPOW, FSUN, FABS, FBLA, PANO = ('Family Run Bubble' + E, 'Family Run Champion' + E, 'Family Run Powder' + E, 'Family Run Sunshine' + E, 'Family Run Absolut - Family' + E, 'Family Piste blau' + E, 'Panorama Piste' + E)
STRASSALM, TOP35, TOP24 = [S30, S30Z, S31, S31R, S33], [S35, S35R, S33, S34R], [S24, S22]
PIECES = {
    # Flachau en Flying Mozart
    '601dc4214513-0': ('1', 'Hermann Maier', ['1 Hermann Maier Weltcupstrecke (Abfahrt Starjet 1)' + I, 'lift:Starjet 2'], 'r'),   # Starjet 1 naar Starjet 2
    'bafa31ca11ab-2': ('2', 'Starjet 2', [STARJET2, SKIWEG, 'lift:Starjet 2'], 'r'),
    '86e6a61f06aa-0': ('17', 'Flying Mozart', [S17, S16B], 'r'),                        # 112 m tussen twee delen van 17, ook begin van 16b
    '86e6a61f06aa-3': ('16b', 'Vordere Widmoos', [S16A, S16B], 'r'),
    'b5ed5a5ae582-1': ('15', 'Kogelalm', ['15 Kogelalmabfahrt' + I, '15 Giftabfahrt' + Z, '14 Kammabfahrt' + I, '14 Steilhang Mulde' + Z, '14 Skiweg Topliner' + E], 'r'),
    # Alleen hierlangs kom je bij het dalstation van de Panorama Link, dus dit volgt de lift en niet '14 Skiweg Topliner'
    **dict.fromkeys(['f406e7d0939f-0', 'f406e7d0939f-1', 'f406e7d0939f-2'], ('15', 'Skiweg Panorama Link', ['lift:Panorama Link'], 'b')),
    'b0e891be18ca-0': ('4', 'Achterjet', ['4 Abfahrt Achterjet' + I, SKIWEG], 'r'),
    # Grießenkar: korte stukken op de top waar meer pistes beginnen, en de hoofdroute van de Achterjet naar de Starjet 3
    '51d30203ad18-0': ('10', 'Verbinding Panorama Link', [S10, S17], 'b'),               # van het dalstation van de Panorama Link naar 17
    '255fc45ba590-0': ('12', 'Rote 8er', [S12, S7, S7A], 'r'),
    '255fc45ba590-1': ('12', 'Rote 8er', [S12, 'lift:Panorama Link'], 'r'),
    '6661dc6f94ac-0': ('12', 'Rote 8er', [S12, S7], 'r'),
    **dict.fromkeys(['89316e6e5ec0-0', '91afb3b3611b-0', '91afb3b3611b-1'], ('3', 'Starjet 3', [S3, S7A], 'r')),
    'a42a94be92cc-0': ('L', 'Skiweg', [SKIWEG, S7, S7A], 'b'),
    **dict.fromkeys(['a42a94be92cc-1', 'a42a94be92cc-2'], ('L', 'Skiweg', [SKIWEG, S10], 'b')),
    'd1936b3434cf-2': ('L', 'Skiweg', [SKIWEG, S3], 'b'),
    **dict.fromkeys(['d1936b3434cf-3', 'd1936b3434cf-4'], ('L', 'Skiweg', [SKIWEG, 'lift:Starjet 3'], 'b')),
    **dict.fromkeys(['c4e305be1150-4', 'c4e305be1150-5'], ('6', 'Spacejet 2', ['6 Abfahrt Spacejet 2' + I, '6a Abfahrt Spacejet 2' + I, SKIWEG], 'r')),
    'f5c13ec720d9-6': ('7a', 'Spacejet 3 links', ['7a Abfahrt Spacejet 3 (links)' + I, SKIWEG], 'r'),
    # Grafenberg en Sonntagskogel
    **dict.fromkeys(['324bbebac1c5-0', '324bbebac1c5-1', '4747184652d7-0', '4747184652d7-1'], ('24', 'Hachau', TOP24, 'b')),       # vlak stuk op de top
    'c532cc37089f-1': ('24', 'Hachau', [S24, S25R], 'b'),                                # rood 25 komt hier ook uit, op weg naar de Hachaubahn
    '793717a05ab5-1': ('24', 'Hachau naar Sonntagskogel', [S24, S25Z], 'b'),
    '793717a05ab5-2': ('24', 'Hachau naar Sonntagskogel', [S24, S25Z, S25], 'b'),
    '0cb51098cc08-4': ('25', 'Sonntagskogel 1', [S25, S26], 'b'),
    '0cb51098cc08-5': ('25', 'Sonntagskogel 1', [S25, S24, S25Z, S26], 'b'),
    '555422bc5c07-2': ('26', 'Sonntagskogel 2', [S26, S25], 'r'),
    **dict.fromkeys(['06064d1d1214-0', '06064d1d1214-1'], ('26', 'Sonntagskogel 2', [S26, S30, S30Z], 'r')),
    '0d75fcb83632-0': ('30', 'Sonntagskogel blauw', [S30], 'b'),                         # blauw 30 op de pistekaart
    '32719e1a2c19-3': ('30', 'Sonntagskogel', [S30, S30Z], 'r'),
    # Strassalm: vlakke stukken tussen de dalstations, en het laatste stuk van 31 en 33 samen
    **dict.fromkeys(['3fdcedd212c0-0', '3fdcedd212c0-1', 'f01c7958f74f-0'], ('30', 'Strassalm', STRASSALM, 'b')),
    **dict.fromkeys(['229befa2f879-2', '229befa2f879-3'], ('31', 'Hirschkogel blauw', [S31, S31R], 'b')),
    **dict.fromkeys(['229befa2f879-4', '229befa2f879-5'], ('31', 'Hirschkogel blauw', [S31, S31R, S33], 'b')),
    '229befa2f879-6': ('31', 'Hirschkogel blauw', [S31, S31R, S33, S30], 'b'),
    # Gernkogel: vanaf de Strassalmbahn en Buchaubahn naar het begin van 33, 34 en 35
    **dict.fromkeys(['2345072628cd-0', '4901cdf3cdcf-0', '4901cdf3cdcf-1', 'c4511b7688bc-0', '46e41d846c9c-0', '46e41d846c9c-1', '7236ab4ee193-0'], ('35', 'Obergass blauw', TOP35, 'b')),
    '5b00f6a14a25-0': ('35', 'Obergass rood', [S35R, S34R], 'r'),
    **dict.fromkeys(['edd0ce6df772-0', 'edd0ce6df772-1'], ('35', 'Obergass blauw', [S35, S36, S36R, 'lift:Obergassalmbahn'], 'b')),  # van de gondel naar de Obergassalmbahn
    # Dalafdaling Alpendorf: de lijst noemt de hele afdaling blauw 36 (4290 m), de pistekaart tekent hem onder de Kreistenalm rood
    **dict.fromkeys(['545727596c6d-0', '545727596c6d-2', '3fb18c8f300b-2', 'd2a6bb13998a-1', '55d1ff38c8aa-0'], ('36', 'Talabfahrt Alpendorf blauw', [S36, S36R], 'b')),
    **dict.fromkeys(['545727596c6d-3', 'de4090700aab-0', '3fb18c8f300b-0'], ('36', 'Talabfahrt Alpendorf rood', [S36, S36R], 'r')),
    '3fb18c8f300b-1': ('36', 'Talabfahrt Alpendorf rood', [S36R], 'r'),                  # steil en recht (41%), de blauwe lus ligt ernaast
    **dict.fromkeys(['2d299863cef4-0', '3b4b3b84591f-0'], ('', 'Verbinding dal Alpendorf', [], 'b')),
    # Shuttleberg, kant van Kleinarl. Lumberjack: "durchgehend ab der Fürstwand", langs de Speed Course en onderin naast de lift
    **dict.fromkeys(['8e04221586d2-0', '8e04221586d2-1', 'ed880700b701-0'], ('', 'Lumberjack', [LUMB], 'r')),
    '8e04221586d2-2': ('', 'Family Run Bubble', [FBUB, SCHU, LUMB], 'b'),
    **dict.fromkeys(['8e04221586d2-3', '8e04221586d2-4', '49f194194a7d-0'], ('', 'Family Run Bubble', [FBUB, SCHU], 'b')),
    **dict.fromkeys(['abf497945bd4-1', 'fdd588f69fa5-0'], ('', 'Family Run Champion', [FCHA, LUMB], 'b')),
    '4e3ed1acc7fa-0': ('', 'Family Run Bubble', [FBUB, SCHU, LUMB], 'b'),               # van de Panorama Link naar de kant van Kleinarl
    **dict.fromkeys(['7057cec756b7-0', '7057cec756b7-1'], ('', 'Family Run Bubble', [FBUB, SCHU], 'b')),
    **dict.fromkeys(['05961e50a707-2', '05961e50a707-3', '05961e50a707-4'], ('', 'Schüttalm Piste', [SCHU, FBUB], 'r')),
    '793ded7c1d82-0': ('', 'Schüttalm Piste', [SCHU, FBUB, BUBB], 'r'),
    **dict.fromkeys(['0528c21e3204-0', '0caf3a669f4f-0'], ('', 'Bubble Piste', [BUBB], 'r')),
    **dict.fromkeys(['a49a94b381a1-1', 'a49a94b381a1-2', 'a49a94b381a1-3'], ('', 'Bubble Piste', [BUBB, FBUB], 'r')),
    'a49a94b381a1-5': ('', 'Bubble Piste', [BUBB, FBUB, SCHU, 'lift:4 SB Bubble Shuttle'], 'r'),      # Champion Shuttle naar Bubble Shuttle
    # Shuttleberg, kant van Flachauwinkl. Boven lopen rood en blauw naast elkaar naar de Panorama Link
    **dict.fromkeys(['842be6bf7812-0', '21fc15038db2-0', '21fc15038db2-1', '2c64234dd624-0', *(f'c594090fc5a5-{i}' for i in range(5))], ('', 'Family Run Powder', [FPOW, POWD], 'b')),
    **dict.fromkeys(['4d6b69d653bb-0', 'dddd4488620a-0'], ('', 'Panorama Piste', [PANO, FABS], 'b')),
    **dict.fromkeys(['9160c06f6c2e-0', '9160c06f6c2e-1', '53179980c227-0'], ('', 'Family Run Absolut-Family', [FABS, PANO, FBLA], 'b')),
    'e6f18920f809-1': ('', 'Absolut Piste', ['Absolut Piste' + I, FABS], 'r'),
    '1c2015b97593-0': ('', 'Family Run Absolut-Family', [FABS, FROT], 'b'),
    '1c2015b97593-1': ('', 'Family Run Absolut-Family', [FABS, FROT, 'lift:6 SB Family Shuttle'], 'b'),   # Sunshine Shuttle naar Family Shuttle
    '6d74e68678ea-0': ('', 'Family Run Sunshine', [FSUN, SUNP], 'b'),
    '7c895c070086-6': ('', 'Sunshine Piste', [SUNP, FROT], 'r'),
}
# Geen gewone piste: het funpark op de Hirschkogel en een toerroute. De app stuurt daar niemand langs.
DROP = [(r'31$', r'^Funpark'), (r'3$', r'^Skitour')]
# Namen van liften in LiftRadar, waar ze afwijken van OSM
LIFT_KEYS = {
    'Sonntagskogelbahn I': 'Sonntagskogelbahn 1', 'Sonntagskogelbahn II': 'Sonntagskogelbahn 2', 'Sonntagskogelbahn III': 'Sonntagskogelbahn 3',
    'Grafenbergbahn 1': '21 Grafenbergbahn 1', 'Grafenbergbahn 2': '22 Grafenbergbahn 2', 'Grafenberglift': '23a Schlepplift Grafenberg',
    'Hachau-Bahn': '6er Sesselbahn Hachau', 'G-Link Wagrain': '20 G-LINK Wagrain (130 Personen)', 'Hahnbaumlift': '65 SL Hahnbaum',
    'Stegbachlift': '32 Stegbachlift', 'Lacknerlift': '5a SL Lackner', 'Dinojet': 'Dinojet TL', 'Kogelalmbahn': '15 Kogelalmbahn',
    'Top Liner': '14 Topliner - Mulde', 'Flying Mozart I': 'Seilbahn Flying Mozart 1', 'Flying Mozart II': 'Seilbahn Flying Mozart 2',
    'Rote 8er I': 'Rote 8er Gondel 1', 'Rote 8er II': 'Rote 8er Gondel 2', 'Bubble Shuttle': '4 SB Bubble Shuttle',
    **{f'{x} Shuttle': f'6 SB {x} Shuttle' for x in ('Champion', 'Lumberjack', 'Powder', 'Absolut', 'Family', 'Sunshine')},
}
SHOW = {'Sonntagskogelbahn I': 'Sonntagskogelbahn 1', 'Sonntagskogelbahn II': 'Sonntagskogelbahn 2', 'Sonntagskogelbahn III': 'Sonntagskogelbahn 3',
        'Flying Mozart I': 'Flying Mozart 1', 'Flying Mozart II': 'Flying Mozart 2', 'Rote 8er I': 'Rote 8er 1', 'Rote 8er II': 'Rote 8er 2',
        'Alpendorf Gondelbahn': 'Gondel Alpendorf', 'G-Link Wagrain': 'G-Link', 'Hachau-Bahn': 'Hachaubahn', 'Top Liner': 'Topliner'}
TYPE = {'chairlift': 'stoel', 'gondola': 'gondel', 'cable-car': 'gondel', 't-bar': 'sleep', 'platter': 'sleep'}
# Rijdt volgens OSM maar één kant op, maar is een verbindingsbaan die in beide richtingen personen vervoert
BOTH = {'Panorama Link'}
# Hier mag je volgens het skigebied ook mee naar beneden ("Single ride down", winter 2026/27).
# Bron: www.snow-space.com/en/skitickets/single-rides-pedestrian-tickets, gelezen 25-12-2026. De app gebruikt dat alleen voor de weg naar huis.
DOWN = {'Achterjet', 'Starjet 1', 'Starjet 2', 'Spacejet 1', 'Grafenbergbahn 1', 'Grafenbergbahn 2', 'Flying Mozart I', 'Flying Mozart II', 'Kogelalmbahn',
        'Rote 8er I', 'Rote 8er II', 'Alpendorf Gondelbahn', 'Obergassalmbahn', 'Strassalmbahn', 'Gernkogelbahn',
        'Champion Shuttle', 'Sunshine Shuttle'}                                         # Shuttleberg: alleen deze twee, tot 16:15. Bron: www.shuttleberg.com/en/info-service/opening-hours, gelezen 26-12-2026
# Tikfout in OSM: 32200 personen per uur
CAP_FIX = {'Sonntagskogelbahn II': 3220}

# Begintijd in minuten na middernacht. Zonder vermelding 08:30. Bron: tijden per lift op www.skiamade.com, gelezen 25-12-2026
OPENS = {**dict.fromkeys(['Buchaubahn', 'Hirschkogelbahn', 'Strassalmbahn', 'Sonntagskogelbahn II', 'Sonntagskogelbahn III', 'Stegbachlift', 'Hahnbaumlift', 'Lacknerlift'], 540),
         **dict.fromkeys(['Bubble Shuttle', 'Champion Shuttle', 'Lumberjack Shuttle', 'Powder Shuttle', 'Absolut Shuttle', 'Family Shuttle', 'Panorama Link'], 525)}       # Sunshine Shuttle om 08:30: dat zegt shuttleberg.com zelf (26-12-2026), skiamade.com zegt 08:45
# "Early Bird Skiing": deze liften beginnen vanaf 8 januari 2027 om 08:00 (www.snow-space.com/operationhours, gelezen 25-12-2026)
EARLY_FROM, EARLY = '2027-01-08', {'Alpendorf Gondelbahn', 'Achterjet', 'Grafenbergbahn 1', 'Grafenbergbahn 2'}
# Rijtijd in minuten. De bron rekent stoeltjesliften zonder gegevens met 2,6 m/s, maar koppelbare stoelen rijden 5 m/s.
RIDE = {'Lumberjack Shuttle': 6, 'Panorama Link': 9,                                    # www.shuttleberg.com, 25-12-2026
        'Starjet 2': 7, 'Starjet 3': 4.3, 'Spacejet 2': 8.3, 'Family Shuttle': 5.7,     # skiresort.info en lift-world.info, 25-12-2026
        'Grafenbergbahn 1': 3.2}                                                        # de 10 min in de bron geldt voor beide delen samen
FAST = {'Spacejet 1', 'Spacejet 3', 'Starjet 1', 'Champion Shuttle', 'Bubble Shuttle', 'Powder Shuttle', 'Absolut Shuttle', 'Sunshine Shuttle'}   # koppelbaar

# ---------- hutten: wat we ervan weten ----------
# Alles hieronder is gelezen op 25 december 2026. Staat er een ouder jaar bij, dan is de bron zelf ouder.
# Niets gevonden of tegenspraak? Laat het veld weg: de app zegt dan dat hij het niet weet.
#   svc     tafel, zelf of beide; hoe = waar de bediening zit
#   eten    waar de keuken om bekendstaat, volgens de bron
#   partner Genusspartner van Ski amadé: gekeurd op streekkeuken en wijn (lijst op skiamade.com)
#   ff      punten van 100 voor eten, sfeer en bediening in de Falstaff Hüttenguide 2025
#   prijs   wiener schnitzel van varkensvlees met bijgerecht, en kaart = de datum van de menukaart
#   muz     muziek
#   open    openingsdagen deze winter; dicht = weekdagen (0 = zondag) of datums waarop de hut dicht is
#   src     waar het staat; web = eigen site, als OpenStreetMap er geen heeft
GEZIEN = '2026-12-25'
JO, HG, FF, SR = 'josalzburg.com', 'huettenguide.net', 'Falstaff 2025', 'skiresort.info'
LIFTEN = 'zolang de liften draaien'
HUTS = {
    # Alpendorf
    'Kreistenalm': dict(svc='tafel', hoe='ook op het terras', eten='eigen spek en zelfgebakken taart', ff=86, open='elke dag 9:00-17:00', src=['kreistenalm.at', JO, HG, FF]),
    'Buchau Saletti': dict(naam='Buchau Salettl', svc='tafel', open='zolang de Buchaubahn draait', src=[JO, 'snow-space.com']),
    'Buchauhütte': dict(svc='beide', hoe='aan tafel op het terras en in de Jagastubn', eten='streekgerechten uit een grote pan, saladebuffet en eigen pizza', ff=83, open=LIFTEN, src=['snow-space.com', JO, HG, FF]),
    'Gernkogelalm': dict(svc='beide', eten='vers gekookt met producten van de eigen biologische boerderij', open=LIFTEN, web='https://www.gernkogelalm.at/', src=['gernkogelalm.at', JO]),
    'Gondl Stubn': dict(svc='zelf', muz='dj in de Yeti-Bar ernaast', open=LIFTEN, web='https://www.gondl-stubn.at/', src=[JO, 'gondl-stubn.at']),
    'Straßalm': dict(naam='Strassalm', svc='beide', eten='vlees grotendeels van de eigen boerderij, burger van het huis', open=LIFTEN, src=[JO]),
    'Großunterberg Alm': dict(svc='tafel', src=['een gast op Tripadvisor (2023)']),
    'Oberforsthofalm': dict(svc='tafel', eten='steaks en wild uit de streek', partner=True, prijs=19.9, kaart='2026-12', src=['oberforsthofalm.at', JO, 'skiamade.com']),   # doordeweeks open vanaf 11 of vanaf 15 uur: eigen site en toeristenbureau spreken elkaar tegen
    'SternAlm': dict(svc='tafel', eten='streekproducten, geen kant-en-klaar', partner=True, open='elke dag, warme keuken 11:00-20:00', src=['stern-alpendorf.at', JO, 'skiamade.com']),
    'Butz & Stingl': dict(muz='partymuziek', open='elke dag vanaf 11:00, keuken vanaf 12:00', src=['butzundstingl.at', JO]),
    'Tenne, Apres ski & more': dict(muz='après-ski', open='elke middag tot in de avond', src=[JO]),
    'Gasthaus Hetzenbichl': dict(open='van half oktober tot maart', src=[JO]),
    # Grafenberg
    'Grafenbergalm': dict(svc='zelf', hoe='in de ZoomRoom soms aan tafel', eten='biologisch rundvlees', open='8:30-18:00, warme keuken tot 16:00, donderdag dicht', dicht=[4], src=['grafenbergalm.at', 'wagrain-kleinarl.at']),
    'Starchenstadl': dict(svc='beide', eten='vlees en wild van de eigen boerderij en jacht, eigen brood', partner=True, muz='elke dag vanaf 14:00 een dj', src=['starchenstadl.at', 'skiamade.com']),
    'Berggasthof Höllenstein': dict(svc='tafel', eten='elke dag vers, met producten uit de streek', src=['hoellenstein.at']),
    # De site van de Sonnalm schrijft '2026' achter de maandagen in januari en maart, maar alleen in 2027 zijn dat maandagen.
    'Sonnalm': dict(eten='burgers en Kaiserschmarrn van het huis', open='elke dag, behalve enkele maandagen in januari en maart',
                    dicht=['2027-01-11', '2027-01-18', '2027-01-25', '2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'], src=['sonnalm-wagrain.com']),
    'Kühbergalm': dict(naam='Kühberg’s (Kühbergalm)', bar=False, eten='dagmenu en streekgerechten', partner=True, prijs=19.4, kaart='2026-12', muz='vanaf januari live op dinsdag en donderdag vanaf 16:00',
                       open='elke dag 10:00-22:00, keuken 11:00-20:00', web='https://www.kuehbergs.at/', src=['kuehbergs.at', 'skiamade.com']),
    # Wagrain
    'Auhofalm': dict(svc='beide', prijs=19.8, kaart='2026-10', muz='après-skifeest van donderdag tot en met zondag', open='elke dag 8:00-17:00', src=['auhofalm.at', SR]),
    'Almstadl': dict(svc='tafel', prijs=18.2, kaart='2026-11', muz='après-ski vanaf 16:00', src=['almstadl.at', 'reisefunken.de (2024)']),
    'Wagrainerhaus': dict(svc='tafel', eten='spareribs en pulled pork uit de smoker', prijs=18.2, kaart='2026-11', web='https://www.almstadl.at/', src=['almstadl.at', 'reisefunken.de (2024)']),
    'Koglalm': dict(naam='Kogelalm', svc='tafel', eten='de eigenaar kookt zelf, met keurmerk voor Oostenrijkse producten', partner=True, src=['kogelalm.at', 'skiamade.com']),
    'Gipfelstadl': dict(svc='beide', hoe='binnen aan tafel, op het terras zelf halen', ff=85, open='elke dag 9:00-17:30', src=[HG, 'wagrain-kleinarl.at', FF]),
    'Franzl Alm': dict(muz='livemuziek', src=['wagrain-kleinarl.at']),
    'Gifthütte': dict(eten='stevige huttenkost, binnen een tegelkachel', src=['wagrain-kleinarl.at']),
    'Edelweißalm': dict(eten='rundvlees, eieren en kruiden van de eigen boerderij', open='elke dag 10:00-18:00', web='https://www.edelweiss-alm.com/', src=['edelweiss-alm.com']),
    'Wilderer Alm': dict(prijs=16.5, kaart='2024', muz='après-ski', web='https://www.wildereralm-wagrain.at/', src=['wildereralm-wagrain.at']),
    'Almmonte Restaurant': dict(svc='tafel', muz='in het weekend een dj', src=['skiresort.com']),
    'Kuhstall': dict(muz='après-ski met geregeld een dj', src=['skiresort.com']),
    # Flachau
    'Lisa Alm': dict(svc='tafel', eten='vers, vooral uit de streek, met eigen patisserie', partner=True, ff=90, muz='een dj, overdag rustig en later house', open='elke dag 9:00-17:00, keuken 11:00-16:00', src=['lisa-alm.at', SR, HG, FF]),
    'Ansitz': dict(svc='beide', eten='rundvlees van de familieboerderij en wild uit eigen jacht', web='https://www.ansitz.at/', src=['ansitz.at']),
    'Griessenkarhaus': dict(eten='rundvlees van eigen biologische hooglanders', ff=85, prijs=16.5, kaart='2024-11', open='elke dag vanaf 8:00, warme keuken 8:30-16:00', web='https://www.griessenkarhaus.at/', src=['griessenkarhaus.at', FF]),
    'Waldgasthof': dict(eten='vers, met producten uit de streek', partner=True, open='elke dag, keuken 10:00-16:30', web='https://www.waldgasthof.at/', src=['waldgasthof.at', 'skiamade.com']),
    'Neureitalm': dict(open='elke dag 8:30-18:00', src=['flachau.com']),
    'Hofalm': dict(svc='zelf', eten='eigen kaas, brood en spek', open='elke dag tot 17:30', web='https://www.unterhof-flachau.at/skihuetten.html', src=['flachau.com', 'unterhof-flachau.at']),
    'Latschenhof': dict(svc='zelf', src=['flachau.com']),
    'Birkhahnalm': dict(svc='zelf', src=['flachau.com', HG]),
    'Jandlalm': dict(svc='beide', src=[HG]),
    'Munzenalm': dict(naam='Berggasthof Munzen', svc='tafel', hoe='à la carte', eten='elke dag een ander menu', open='warme keuken tot 20:00', web='https://www.munzen.at/', src=['munzen.at']),
    'Unterbergalm': dict(eten='streekgerechten', open='vanaf 9:00, zolang de liften draaien', src=['munzen.at']),
    'Purzelbaum Alm': dict(ff=86, open='elke dag vanaf 10:00', src=['boutiquehotelbianca.at', FF]),
    'Brennhütt\'n': dict(ff=88, src=[FF]),
    'Schonzeit': dict(svc='tafel', src=[HG]),
    'Fliegenpilz': dict(muz='après-ski', open='elke dag 9:00-23:00, zolang de gondel draait', src=['munzen.at']),
    'Hofstadl': dict(muz='grote après-skitent', src=['skiresort.com']),
    # Shuttleberg. Winklalm: Falstaff geeft 86 punten, gasten op Tripadvisor klagen over de bediening. Daarom leeg.
    'Schüttalm': dict(partner=True, src=['skiamade.com']),
    'Hubertusalm': dict(svc='beide', eten='Salzburgse keuken, ook veganistisch', ff=86, src=['skiresort.de', FF]),
    'Frauenalm': dict(svc='zelf', ff=84, src=[HG, FF]),
}
# Alleen in de zomer open (josalzburg.com), hoort dus niet in de winterapp
ZOMER = {'Obergaßalm'}
# Niet in OpenStreetMap. Plek: van de eigen site; Lisa Alm van travel.sygic.com, klopt met de hoogte (1520 m) en de pistes op haar eigen site.
EXTRA = [('Auhofalm', 47.328066, 13.328748, 'https://www.auhofalm.at/'), ('Almstadl', 47.326256, 13.339174, 'https://www.almstadl.at/'),
         ('Lisa Alm', 47.338858, 13.361296, 'https://www.lisa-alm.at/'), ('SternAlm', 47.320049, 13.205451, 'https://www.stern-alpendorf.at/')]
SCHATTING = {'Lisa Alm'}


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(47.32)))


def tot_lijn(p, g):
    """afstand in meters van een punt tot een lijn van punten, en waar op de lijn (punt 2,4 = 40% tussen punt 2 en 3)"""
    kx, ky = 111320 * math.cos(math.radians(p[0])), 110540
    q = [((c[1] - p[1]) * kx, (c[0] - p[0]) * ky) for c in g]
    best = (math.hypot(*q[0]), 0)
    for j, ((ax, ay), (bx, by)) in enumerate(zip(q, q[1:])):
        dx, dy = bx - ax, by - ay
        f = max(0, min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) or 1)))
        best = min(best, (math.hypot(ax + f * dx, ay + f * dy), j + f))
    return best


idx, nodes = {}, []
for n in T['nodes']:
    lo, la, el = n['location']['coordinates']
    idx[n['id']] = len(nodes)
    nodes.append([round(la, 5), round(lo, 5), round(el)])

# Kleur: b(lauw), r(ood), z(wart). Wijkt OSM af van de officiële kleur, dan geldt de moeilijkste van de twee.
COLOR = {'blue': 'b', 'red': 'r', 'black': 'z'}
OFFICIAL = {'easy': 'b', 'intermediate': 'r', 'difficult': 'z'}
unmapped, trails, hoogtes, left = defaultdict(int), [], [], dict(PIECES)
for t in T['trails']:
    ref, nm, d, pid = t.get('ref') or '', de(t['name']), t['difficulty'], t['id'].split('osd-')[-1]
    if any(re.match(r, ref) and re.search(n, nm) for r, n in DROP):
        continue
    c = COLOR[d]
    if pid in left:
        no, label, keys, c = left.pop(pid)
    else:
        for rr, rn, col, no, label, keys in NAMES:
            if re.match(rr, ref) and re.search(rn, nm) and (col is None or col == d):
                break
        else:
            no, label, keys = ref.split(', ')[-1], '' if nm == 'Piste' else nm.split(',')[0], []
        if len(keys) == 1:
            c = max(c, OFFICIAL[keys[0].split('#')[1]], key='brz'.index)
    hoogtes.append([q[2] for q in t['geometry']['coordinates']])
    if not keys:
        unmapped[f'{ref}|{nm}|{d}'] += t['lengthM']
    trails.append(dict(id=pid, a=idx[t['fromNodeId']], b=idx[t['toNodeId']], len=t['lengthM'], d=c, no=no, nm=label, k=list(keys),
                       **({'eens': 1} if isinstance(keys, EENS) else {}), g=[[round(q[1], 5), round(q[0], 5)] for q in t['geometry']['coordinates']]))
assert not left, f'PIECES bestaan niet meer in de bron: {list(left)}'

lifts = []
for l in T['lifts']:
    nm, ty = de(l['name']), TYPE.get(l['type'])
    if not ty:
        continue                                   # loopbanden en touwliftjes
    s = [idx[i] for i in l['stationNodeIds']]
    vert = nodes[s[-1]][2] - nodes[s[0]][2]
    if ty == 'sleep' and vert < 150:
        continue                                   # oefenliftjes
    g = [[round(c[1], 5), round(c[0], 5)] for c in l['geometry']['coordinates']]
    ride = RIDE.get(nm) or (math.hypot(sum(dist(p, q) for p, q in zip(g, g[1:])), vert) / 5 if nm in FAST else l['rideDurationS'] or 420) / 60
    lifts.append(dict(nm=SHOW.get(nm, nm), k=LIFT_KEYS.get(nm, nm), ty=ty, s=s, min=round(ride, 1),
                      cap=CAP_FIX.get(nm, l['capacityPerHour']), op=OPENS.get(nm, 510), **({'vroeg': 480} if nm in EARLY else {}), both=bool(l['downhillRideAllowed'] or nm in BOTH), **({'af': 1} if nm in DOWN else {}), g=g))

walks = [dict(a=idx[c['fromNodeId']], b=idx[c['toNodeId']], len=c['lengthM']) for c in T['connections'] if c['verified']]
# Een lift omlaag heeft alleen zin als je bij het bergstation kunt komen. Eindigt daar geen piste, dan lopen we vlak vanaf een knooppunt vlakbij.
# Dat geldt voor de Alpendorf Gondelbahn (piste 35 loopt er op 31 m langs, op dezelfde hoogte) en de Kogelalmbahn.
for l in lifts:
    top = l['s'][-1]
    if l.get('af') and top not in {t['b'] for t in trails} | {w['b'] for w in walks}:
        near = [(dist(nodes[i], nodes[top]), i) for i in {t['b'] for t in trails} if dist(nodes[i], nodes[top]) < 80 and abs(nodes[i][2] - nodes[top][2]) <= 5]
        if near:
            walks.append(dict(a=min(near)[1], b=top, len=round(min(near)[0]), af=1))
            print('lopen naar bergstation:', l['nm'], walks[-1])

def hut(nm, la, lo, web=None, oh=None, bar=False, muz=None):
    """Eén hut: plek, alle pistes waar je hem vanaf bereikt (dichtste eerst) en wat we ervan weten. None = te ver van een piste."""
    d = sorted((*tot_lijn((la, lo), t['g']), i) for i, t in enumerate(trails))
    if d[0][0] > 220:
        return None
    k, z, (j, f) = dict(HUTS.get(nm, {})), hoogtes[d[0][2]], divmod(d[0][1], 1)
    z = z[int(j)] + f * (z[min(int(j) + 1, len(z) - 1)] - z[int(j)])                      # hoogte van de piste naast de hut
    h = dict(nm=k.pop('naam', nm), lat=round(la, 5), lon=round(lo, 5), m=round(z / 10) * 10, t=[i for x, _, i in d if x <= max(d[0][0], 70)], n=min(range(len(nodes)), key=lambda i: dist(nodes[i], (la, lo))),
             bar=k.pop('bar', bar), muz=k.pop('muz', muz), oh=oh, web=k.pop('web', web), about=nm in SCHATTING, **k)
    return {k: v for k, v in h.items() if v not in (None, False, [])}


huts, seen = [], []
for p in P:
    nm, lo, la = de(p['name']), *p['location']['coordinates']
    if nm in ZOMER or nm not in HUTS and p['category'] not in ('restaurant', 'bar', 'apres-ski', 'cafe'):
        continue
    if any(dist((la, lo), s[1]) < 40 and s[0][:6] == nm[:6] for s in seen):
        continue
    h = hut(nm, la, lo, p.get('website'), (p.get('openingHours') or {}).get('raw') or None, p['category'] in ('bar', 'apres-ski'), 'après-ski' if p['category'] == 'apres-ski' else None)
    if h:
        huts.append(h)
        seen.append((nm, (la, lo)))
huts += [hut(*x) for x in EXTRA]
missing = set(HUTS) - {s[0] for s in seen} - {x[0] for x in EXTRA}
assert not missing, f'hutten zonder plek: {missing}'

base = {de(v['name']).replace('St. Johann-', ''): [idx[i] for i in v['baseNodeIds']] for v in T['villages']}
# Kenmerk van de pistes en hutten: verandert er een, dan rekent de app de zon opnieuw uit
mark = hashlib.sha1(json.dumps([[t['id'] for t in trails], [[h['lat'], h['lon']] for h in huts]]).encode()).hexdigest()[:8]
out = dict(v=1, data=T['version'], id=mark, vroeg=EARLY_FROM, gezien=GEZIEN, licence='ODbL 1.0', src='© OpenStreetMap contributors, OpenSkiData, via SlopePlan open data',
           nodes=nodes, trails=trails, lifts=lifts, walks=walks, huts=huts, base=base)
OUT.parent.mkdir(exist_ok=True)
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print(f'{OUT.name}: {OUT.stat().st_size // 1024} kB, {len(nodes)} knopen, {len(trails)} pistestukken, {len(lifts)} liften, {len(huts)} hutten')
print(f'zonder status in LiftRadar: {sum(unmapped.values()) / 1000:.1f} km', dict(sorted(unmapped.items(), key=lambda x: -x[1])))
