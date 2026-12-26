"""Leest zon, bewolking en mist uit het webcambeeld bij het bergstation van de Flying Mozart 2 (Panomax, ongeveer 1.850 m).

Gebruik: python3 tools/webcam.py <uit.json>            haalt het nieuwste beeld op en vult uit.json aan
         python3 tools/webcam.py --kijk <beeld.jpg>... analyseert bewaarde beelden, om te controleren
Het beeld zelf wordt nergens bewaard of gepubliceerd, alleen de uitkomst en het tijdstip van de opname.

Hoe het werkt: in de zon is sneeuw warm wit en schaduw blauw, dus liggen de kleuren ver uit elkaar (spreiding). Onder wolken is alles
even grijs. In de mist verdwijnen de contouren (contrast). Een mistzee in het dal is wit, waar je anders donker bos ziet.
De grenzen zijn gekozen op 55 beelden van 15 t/m 25-12-2026. De camera staat soms scheef: daarom geen vaste plekken in het beeld."""
import io, json, os, sys, urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import numpy as np
from PIL import Image
URL = 'https://live-image.panomax.com/cams/4296/recent_reduced.jpg'; WENEN = ZoneInfo('Europe/Vienna')
GEO = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/nwp-v2-1h-1km'

def lees(beeld):
    b = beeld.convert('RGB'); w, h = b.size
    A = np.asarray(b.crop((int(w * .012), int(h * .018), int(w * .98), h)).resize((850, 110), Image.BOX), float); L = A.mean(2); blauw = A[..., 2] - A[..., 0]
    contrast = float(np.abs(np.diff(L, axis=1))[25:70].mean()); spreiding = float(np.percentile(blauw, 95) - np.percentile(blauw, 20)); dal = L[33:56]
    if L.mean() < 70: weer = 'donker'
    elif contrast < 3: weer = 'mist'
    else: weer = 'zon' if spreiding >= 80 else 'half' if spreiding >= 45 else 'wolken'
    return {'weer': weer, 'dalmist': bool(weer in ('zon', 'half') and (dal > 185).mean() >= .4 and (dal < 110).mean() < .14), 'spreiding': round(spreiding), 'contrast': round(contrast, 1)}

def vooruit(log):       # wat GeoSphere voor over drie uur zegt op de plek van de camera. Oude berichten zijn niet terug te halen, en alleen zo is later na te rekenen of het zicht in de app klopt (js/zicht.js)
    t = (datetime.now(timezone.utc) + timedelta(hours=3)).replace(minute=0, second=0, microsecond=0); kop = f'{t.astimezone(WENEN).isoformat()},geosphere 3 uur vooruit,'
    if not 8 <= t.astimezone(WENEN).hour < 17 or log.exists() and kop in log.read_text(): return
    with urllib.request.urlopen(urllib.request.Request(f'{GEO}?parameters=2r,tp,snowlmt&lat_lon=47.326,13.347&start={t:%Y-%m-%dT%H:%M}&end={t:%Y-%m-%dT%H:%M}', headers={'User-Agent': 'webcam-zon/1.0 (non-commercial)'}), timeout=30) as r: w = json.load(r)['features'][0]['properties']['parameters']
    with log.open('a') as f: f.write(f"{kop}vocht {w['2r']['data'][0]:.0f} neerslag {w['tp']['data'][0]:.1f} sneeuwgrens {w['snowlmt']['data'][0]:.0f}\n")

def main():
    if sys.argv[1] == '--kijk':
        for f in sys.argv[2:]: print(Path(f).stem, lees(Image.open(f)))
        return
    if not 8 <= datetime.now(WENEN).hour < 17 and os.environ.get('ALTIJD') != 'true': return print('buiten skitijd')
    uit = Path(sys.argv[1]); oud = json.loads(uit.read_text()) if uit.exists() else {}
    with urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'webcam-zon/1.0 (non-commercial)'}), timeout=30) as r:
        tijd, data = parsedate_to_datetime(r.headers['Last-Modified']).astimezone(timezone.utc), r.read()
    beeld = tijd.strftime('%Y-%m-%dT%H:%M:%SZ'); dag = tijd.astimezone(WENEN).date()
    if datetime.now(timezone.utc) - tijd > timedelta(hours=1): return print('beeld is oud, niets veranderd', beeld)      # camera hapert: dan liever niets dan iets ouds
    reeks = [x for x in oud.get('reeks', []) if x['beeld'] != beeld and datetime.fromisoformat(x['beeld'].replace('Z', '+00:00')).astimezone(WENEN).date() == dag]
    reeks.append({'beeld': beeld, **lees(Image.open(io.BytesIO(data)))}); nieuw = all(x['beeld'] != beeld for x in oud.get('reeks', []))
    if nieuw:
        with uit.with_name('logboek.csv').open('a') as f: f.write(f"{tijd.astimezone(WENEN).isoformat()},webcam,{reeks[-1]['weer']}\n")      # blijft het hele seizoen staan, reeks alleen vandaag
    uit.write_text(json.dumps({'bron': 'Panomax, bergstation Flying Mozart 2', 'reeks': reeks}, ensure_ascii=False)); print(reeks[-1])
    try: vooruit(uit.with_name('logboek.csv'))
    except Exception as e: print('geen verwachting', repr(e))                                                    # het logboek mag de webcam nooit tegenhouden
if __name__ == '__main__': main()
