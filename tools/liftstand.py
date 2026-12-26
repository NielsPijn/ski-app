"""Leest van www.snow-space.com/openlifts welke liften en pistes open zijn (Snow Space en Shuttleberg op één pagina).

Gebruik: python3 tools/liftstand.py <uit.json>              haalt de pagina op en schrijft uit.json, in dezelfde vorm als LiftRadar
         python3 tools/liftstand.py --kijk <pagina.html>    leest een bewaarde pagina, om te controleren
Waarom: LiftRadar kijkt drie keer per dag. Op 26-12-2026 om 12:30 stonden bij LiftRadar vier liften dicht (stand van 09:41) die al open waren.
Staat iets niet op deze pagina, dan blijft voor dat ene ding LiftRadar gelden. robots.txt staat het lezen toe (bekeken 26-12-2026)."""
import html, json, os, re, sys, urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
URL = 'https://www.snow-space.com/openlifts'; WENEN = ZoneInfo('Europe/Vienna')
KLEUR = {'blue': 'easy', 'red': 'intermediate', 'black': 'difficult'}
NAAM = {'10 EUB Panorama Link': 'Panorama Link', '4 SB': '4 SB Bubble Shuttle'}                    # heten op deze pagina anders dan bij LiftRadar

def lees(tekst, net):
    liften, pistes = {l['k'] for l in net['lifts']}, {k for t in net['trails'] for k in t['k'] if not k.startswith('lift:')}; L, P = {}, {}
    for rij in re.split(r'<div class="row row--gutter-width-15 lift-table-row">', tekst)[1:]:
        s, n, k = re.search(r'lift-status--([a-z_]+)', rij), re.search(r'<div class="col-(?:md-)?5[^"]*">\s*([^<]*?)\s*</div>', rij), re.search(r'slope-type--(\w+)', rij)
        if not s or not n: continue
        naam, st = html.unescape(n[1]), {'open': 'open', 'closed': 'closed', 'in_preparation': 'preparation'}.get(s[1], 'unknown')
        bak, sleutel = (P, f'{naam}#{KLEUR.get(k[1])}') if k else (L, NAAM.get(naam, naam))
        if sleutel in (pistes if k else liften): bak[sleutel] = st if bak.get(sleutel, st) == st else 'unknown'     # twee keer op de pagina en ze spreken elkaar tegen: dan weten we het niet
    if len(L) < 30 or len(P) < 45: raise SystemExit(f'pagina ziet er anders uit: {len(L)} liften, {len(P)} pistes')  # dan liever niets dan iets verkeerds
    return {'lifts': [{'name': n, 'status': s} for n, s in L.items()], 'slopes': [dict(zip(('name', 'difficulty'), n.split('#')), status=s) for n, s in P.items()]}

def main():
    net = json.loads((Path(__file__).resolve().parent.parent / 'data/net.json').read_text())
    if sys.argv[1] == '--kijk': return print(json.dumps(lees(Path(sys.argv[2]).read_text(errors='ignore'), net), ensure_ascii=False, indent=1))
    nu = datetime.now(WENEN).replace(microsecond=0)
    dag = 500 <= nu.hour * 60 + nu.minute <= 935                                                    # aan het eind van de dag gaat alles op dicht: dat zegt niets over morgen
    if not dag and os.environ.get('ALTIJD') != 'true': return print('buiten 08:20 tot 15:35')
    with urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'liftstand-lezer/1.0 (non-commercial)'}), timeout=30) as r: tekst = r.read().decode('utf-8', 'ignore')
    uit = {'bron': 'www.snow-space.com/openlifts', 'fetched_at': nu.isoformat(), **lees(tekst, net)}
    naar, dicht = Path(sys.argv[1]), [x['name'] for x in uit['lifts'] if x['status'] == 'closed']; print(nu.isoformat(), 'dicht:', ', '.join(dicht) or 'niets')
    if not dag: return print('buiten 08:20 tot 15:35: alleen gelezen, niet bewaard')
    naar.write_text(json.dumps(uit, ensure_ascii=False))
    with naar.with_name('logboek.csv').open('a') as f: f.write(f"{nu.isoformat()},liften dicht,{'|'.join(dicht)}\n")
if __name__ == '__main__': main()
