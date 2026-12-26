"""Schermtest met Playwright. Kaarttegels en weer zijn nagemaakt, de liftstand is echt (25-12-2026 09:41).
python3 test/scherm_test.py [map voor schermafbeeldingen]
BROWSER=webkit test in de motor van Safari (eerst: playwright install webkit). CHROME=/pad/naar/chrome gebruikt een eigen Chrome."""
import functools, http.server, io, json, math, os, re, shutil, subprocess, sys, tempfile, threading, datetime
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
net = json.loads((ROOT / 'data/net.json').read_text()); status = json.loads((ROOT / 'test/liftstand.json').read_text()); history = json.loads((ROOT / 'test/liftgeschiedenis.json').read_text())
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve(d):
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(d))); threading.Thread(target=s.serve_forever, daemon=True).start(); return s
srv = serve(ROOT)
URL = f'http://127.0.0.1:{srv.server_port}/index.html'
# nagemaakt hoogtemodel dat door de echte hoogtes van de liftstations en kruispunten loopt
P = np.array(net['nodes'], float); PX = (P[:, 1] + 180) / 360 * 4096; PY = (1 - np.arcsinh(np.tan(np.radians(P[:, 0]))) / math.pi) / 2 * 4096
def tile(x, y):
    g = (np.arange(0, 256, 8) + 4) / 256; X, Y = np.meshgrid(x + g, y + g); d2 = (X[..., None] - PX) ** 2 + (Y[..., None] - PY) ** 2 + 1e-5
    w = 1 / d2 ** 1.6; far = np.clip((np.sqrt(d2.min(-1)) - .4) / 1.5, 0, 1); h = (w * P[:, 2]).sum(-1) / w.sum(-1) * (1 - far) + (1500 + 500 * np.sin(X * 3) * np.cos(Y * 2.3)) * far
    v = (np.array(Image.fromarray(h.astype(np.float32)).resize((256, 256), Image.BICUBIC)) + 32768); a = np.zeros((256, 256, 3), np.uint8); a[..., 0] = v // 256; a[..., 1] = v % 256; a[..., 2] = (v % 1) * 256
    b = io.BytesIO(); Image.fromarray(a).save(b, 'PNG'); return b.getvalue()
def weather(cloud=20, base=-1, plekken=None, wind=(22, 15, 315), val=None):
    t0 = datetime.date(2026, 12, 25); tm = [f'{t0 + datetime.timedelta(d)}T{h:02d}:00' for d in range(9) for h in range(24)]
    return [{'hourly': {'time': tm, 'temperature_2m': [base - (e - 900) / 150 + 3 * math.sin((i % 24 - 8) / 24 * 6.28) for i in range(len(tm))], 'precipitation': [val if val is not None else .4 if i < 40 else 0 for i in range(len(tm))], 'cloud_cover': [c] * len(tm), 'wind_gusts_10m': [wind[0]] * len(tm), **({'wind_speed_800hPa': [wind[1]] * len(tm), 'wind_direction_800hPa': [wind[2]] * len(tm)} if len(wind) > 1 else {})}} for e, c in zip((900, 1350, 1800) + (1500,) * 5, [cloud] * 3 + (plekken or [cloud] * 5))]
def met(cloud=10, T=-4, uur=10):       # MET Norway begint bij het uur van nu, in UTC, en zegt niets over daarvoor
    t0 = datetime.datetime(2026, 12, 28, uur); return {'properties': {'timeseries': [{'time': f'{t0 + datetime.timedelta(hours=i):%Y-%m-%dT%H:00:00Z}', 'data': {'instant': {'details': {'air_temperature': T, 'cloud_area_fraction': cloud, 'wind_speed': 4}}, 'next_1_hours': {'details': {'precipitation_amount': 0}}}} for i in range(50)]}}
cam = lambda weer, uur, dal=False: {'reeks': [{'beeld': f'2026-12-28T{uur}:00Z', 'weer': weer, 'dalmist': dal}]}
class World:
    def __init__(s): s.status = status; s.weather = weather(); s.camera = None; s.stand = None; s.offline = False; s.asked = []; s.oud = False; s.met = None
    def __call__(s, r):
        u, H = r.request.url, {'access-control-allow-origin': '*'}
        if u.startswith('http://127.0.0.1'): return r.continue_()
        s.asked.append(u)
        if s.offline: return r.abort()
        if m := re.search(r'terrarium/12/(\d+)/(\d+)', u): return r.fulfill(body=tile(int(m[1]), int(m[2])), content_type='image/png', headers=H)
        if '/history/' in u: return r.fulfill(json=history if 'snow-space' in u else {'lifts': [], 'changes': {'time': [], 'lift': [], 'status': []}}, headers=H)
        if 'liftradar.eu' in u: return r.fulfill(json=s.status, headers=H) if 'snow-space' in u else r.fulfill(status=404, headers=H)
        if u.endswith('/stand.json'): return r.fulfill(json=s.stand, headers=H) if s.stand else r.fulfill(status=404, headers=H)
        if 'githubusercontent' in u: return r.fulfill(json=s.camera, headers=H) if s.camera else r.fulfill(status=404, headers=H)
        if 'open-meteo' in u and s.oud and '800hPa' in u: return r.fulfill(status=400, json={'error': True}, headers=H)
        if 'open-meteo' in u: return r.fulfill(json=s.weather, headers=H)
        if 'api.met.no' in u and s.met: return r.fulfill(json=s.met, headers=H)
        r.abort()
allopen = json.loads(json.dumps(status)); [x.__setitem__('status', 'open') for x in allopen['lifts'] + allopen['slopes']]
def shot(pg, n):
    if SHOTS: pg.screenshot(path=str(SHOTS / f'{n}.png'), full_page=False)
def ok(c, m): assert c, m; print('ok ', m)
DAG = "import { readFileSync } from 'node:fs'; const { skiDay, toGpx } = await import('./test/skidag.mjs'), { makeNet } = await import('./js/core.js'), d = skiDay(makeNet(JSON.parse(readFileSync('data/net.json'))), 1); console.log(JSON.stringify({ gpx: toGpx(d.pts), truth: d.truth }))"
with sync_playwright() as p:
    b = getattr(p, os.environ.get('BROWSER', 'chromium')).launch(**({'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}))
    def page(world, nu, scheme='light', **k):
        c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, color_scheme=scheme, locale='nl-NL', timezone_id='Europe/Amsterdam', reduced_motion='reduce', **k); pg = c.new_page(); pg.errors = []
        pg.on('pageerror', lambda e: pg.errors.append(str(e))); c.route('**/*', world); pg.goto(f'{URL}?test&nu={nu}'); pg.wait_for_selector('#nu h1'); return pg
    done = lambda pg: pg.wait_for_function("window.__pw.st&&window.__pw.files[0]&&window.__pw.sun[window.__pw.now.day]", timeout=60000)
    # 1. alles open, 11:00
    w = World(); w.status = allopen; pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); shot(pg, '1-start')
    pg.click('#nu [data-kies]'); pg.click('#blad >> text=Buchaubahn'); pg.wait_for_selector('.kaartje'); shot(pg, '2-nu')
    ok(pg.locator('#nu .kaartje').count() == 3, 'drie voorstellen'); t = pg.locator('#nu').inner_text(); print(t[:900]); ok('Alpendorf.' not in t or 'uiterlijk' not in t.lower(), 'om 11:00 geen verhaal over de terugweg'); ok('20% bewolkt' in t, 'onderaan staat hoeveel bewolking er is')
    ok(pg.evaluate('document.documentElement.scrollWidth') <= 390, 'niets steekt buiten beeld')
    pg.click('[data-focus=zon]'); ok(pg.locator('[data-focus=zon]').get_attribute('aria-pressed') == 'true', 'zon voorop')
    pg.locator('[data-neem]').first.click(); shot(pg, '3-afdaling'); pg.reload(); pg.wait_for_selector('#nu h2'); ok('Je afdaling' in pg.locator('#nu').inner_text(), 'onthoudt je afdaling na herstart'); ok('Welke lift pak je daarna' in pg.locator('#nu').inner_text(), 'afdaling gekozen'); pg.locator('#nu .lijst [data-lift]').first.click(); ok(pg.locator('#nu .kaartje').count() >= 1, 'volgende lift geeft nieuwe voorstellen')
    pg.click('nav [data-tab=lunch]'); shot(pg, '4-lunch'); ok(pg.locator('.hut').count() == 3, 'drie hutten'); pg.click('[data-hutten]'); ok(pg.locator('.hut').count() > 4, 'de rest achter een knop'); print(pg.locator('#lunch').inner_text()[:700]); shot(pg, '4-lunch-alle')
    pg.locator('.hut').first.click(); shot(pg, '5-hut'); h = pg.locator('#blad h1').inner_text(); t = pg.locator('#blad').inner_text(); ok('Bron:' in t and 'december 2026' in t, 'hut met bron en datum'); ok(pg.evaluate('document.activeElement.id') == 'bladin', 'geen knop die al gekozen lijkt'); pg.click('#blad [data-toon]'); pg.wait_for_timeout(1500); pg.locator('#map').click(); k = pg.locator('#blad[open] h1').inner_text(timeout=5000); shot(pg, '5-hut-kaart'); ok(k == h, f'hut op de kaart is aan te tikken, ook met de route in beeld: {h} geeft {k}'); pg.click('[data-dicht]')
    pg.click('nav [data-tab=kaart]'); pg.wait_for_timeout(2500); shot(pg, '6-kaart'); pg.click('nav [data-tab=nu]'); pg.locator('[data-neem]').first.click(); pg.locator('[data-kaart]').first.click(); pg.wait_for_timeout(1500); shot(pg, '7-route')
    pg.click('nav [data-tab=meer]'); shot(pg, '8-meer'); ok(pg.evaluate('document.documentElement.scrollWidth') <= 390, 'Meer past')
    # 1b. wachttijden uit een GPX-bestand: eerst nergens minuten, daarna met het aantal metingen
    lift = lambda nm: pg.evaluate("nm => { const S = window.__pw, i = S.net.lifts.findIndex(l => l.nm === nm); window.__lift(i); return document.getElementById('blad').innerText; }", nm)
    dag = json.loads(subprocess.run(['node', '--input-type=module', '-e', DAG], cwd=ROOT, capture_output=True, check=True).stdout); bestand = {'name': 'skidag.gpx', 'mimeType': 'application/gpx+xml', 'buffer': dag['gpx'].encode()}; nm = dag['truth'][0]['l']; mine = sorted(x['m'] for x in dag['truth'] if x['l'] == nm)
    ok('wachttijd' not in lift(nm), 'zonder meting geen wachttijd'); pg.click('#blad [data-dicht]')
    with pg.expect_file_chooser() as fc: pg.click('[data-gpx]')
    fc.value.set_files(bestand); pg.wait_for_selector('#blad [data-weg]'); shot(pg, '14-metingen'); print(pg.locator('#blad').inner_text()[:420]); ok(pg.locator('#blad [data-weg]').count() == len(dag['truth']), 'elke liftrit in het bestand levert een meting op')
    pg.click('#blad [data-dicht]'); pg.set_input_files('#gpx', bestand); pg.wait_for_selector('#blad >> text=telt niet dubbel'); ok(pg.locator('#blad [data-weg]').count() == len(dag['truth']), 'hetzelfde bestand telt niet dubbel'); pg.click('#blad [data-dicht]')
    t = lift(nm); shot(pg, '15-lift'); print(t[:260]); ok(f'({len(mine)} metingen)' in t and 'Gemeten wachttijd: meestal rond' in t, 'lift toont de gemeten wachttijd met het aantal metingen'); pg.click('#blad [data-dicht]')
    pg.click('[data-metingen]'); k = pg.locator('#blad [data-weg]').first; k.click(); ok('nog een keer' in k.inner_text(), 'wissen vraagt eerst'); k.click(); ok(pg.locator('#blad [data-weg]').count() == len(dag['truth']) - 1, 'meting gewist'); pg.click('#blad [data-dicht]')
    pg.set_input_files('#gpx', {'name': 'foto.jpg', 'mimeType': 'image/jpeg', 'buffer': bytes(range(256))}); pg.wait_for_selector('#blad >> text=geen spoor met tijden'); ok(True, 'verkeerd bestand: duidelijke uitleg'); pg.click('#blad [data-dicht]'); shot(pg, '16-meer-metingen'); ok(not pg.errors, f'geen fouten {pg.errors}')
    # 1c. elk scherm op elke breedte: niets buiten beeld, geen afgekapte knop, geen namen over elkaar op de kaart
    KNEL = "() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('button, h1, h2, p, dd')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.innerText.slice(0, 40))]"
    OVER = "() => { const r = [...document.querySelectorAll('.lab span')].filter(e => e.offsetWidth && e.style.visibility !== 'hidden').map(e => [e.textContent, e.getBoundingClientRect()]); return { n: r.length, dubbel: r.flatMap(([a, p], i) => r.slice(i + 1).filter(([, q]) => p.left < q.right && p.right > q.left && p.top < q.bottom && p.bottom > q.top).map(([b]) => a + ' en ' + b)) }; }"
    for breed, hoog in ((320, 568), (375, 667), (440, 956)):
        w = World(); w.status = allopen; pg = page(w, '2026-12-28T14:05:00%2B01:00'); pg.set_viewport_size({'width': breed, 'height': hoog}); done(pg); mis = [pg.evaluate(KNEL)]; pg.click('#nu [data-kies]'); mis.append(pg.evaluate(KNEL)); pg.click('#blad >> text=Flying Mozart 2'); mis.append(pg.evaluate(KNEL)); pg.click('[data-terug]'); mis.append(pg.evaluate(KNEL)); pg.click('#blad [data-dicht]'); pg.locator('[data-neem]').last.click(); mis.append(pg.evaluate(KNEL)); pg.click('nav [data-tab=lunch]'); mis.append(pg.evaluate(KNEL)); pg.locator('.hut').first.click(); mis.append(pg.evaluate(KNEL)); pg.click('#blad [data-dicht]'); pg.click('nav [data-tab=meer]'); mis.append(pg.evaluate(KNEL)); pg.click('nav [data-tab=kaart]'); pg.wait_for_timeout(300); mis.append(pg.evaluate(KNEL)); k = pg.evaluate(OVER); shot(pg, f'23-kaart-{breed}'); ok(pg.evaluate("() => { const r = [...document.querySelectorAll('.tijd div:first-of-type > *')].map(e => e.getBoundingClientRect()); return r.every((a, i) => a.right <= innerWidth && r.slice(i + 1).every(b => a.right <= b.left || a.bottom <= b.top)) && document.querySelector('.tijd b').scrollWidth <= document.querySelector('.tijd b').clientWidth; }"), 'tijd en legenda vallen niet over elkaar'); pg.evaluate('void window.__kaart().setZoom(13, { animate: false })'); pg.wait_for_timeout(200); k2 = pg.evaluate(OVER)
        ok(all(m[0] <= 0 and len(m) == 1 for m in mis), f'{breed} px breed: alles past {[m for m in mis if m[0] > 0 or len(m) > 1]}'); ok(k['n'] > 3 and k2['n'] > 3 and not k['dubbel'] and not k2['dubbel'], f'{breed} px breed: geen namen over elkaar op de kaart {k} {k2}'); pg.close()
    # 2. liftstand van 25 december, in Wagrain: terugweg geblokkeerd
    w = World(); pg = page(w, '2026-12-28T10:30:00%2B01:00', 'dark'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Grafenbergbahn 2'); t = pg.locator('#nu').inner_text(); shot(pg, '9-dicht'); ok('niet terug in Alpendorf' in t and 'Strassalmbahn is dicht' in t, 'waarschuwt als de terugweg dicht is')
    ok('Hirschkogelbahn' not in t, 'dichte lift niet als doel')
    # 3. laat in de middag bij Flachau
    w = World(); w.status = allopen; pg = page(w, '2026-12-28T13:45:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Achterjet'); t = pg.locator('#nu').inner_text(); ok('uiterlijk' not in t.lower() and 'richting' not in t, 'om 13:45 bij Flachau nog niets over de terugweg')
    pg.goto(f'{URL}?test&nu=2026-12-28T14:25:00%2B01:00'); pg.wait_for_selector('#nu .kop h1'); done(pg); t = pg.locator('#nu').inner_text(); shot(pg, '10-laat'); ok(re.search(r'Uiterlijk 14:4\d richting Alpendorf', t) and pg.locator('.meld:has-text("richting")').count() == 0, 'vanaf een half uur van tevoren één regel'); pg.click('[data-terug]'); t = pg.locator('#blad').inner_text(); shot(pg, '11-terug'); ok(re.search(r'weleens dicht: \S.* \(\d+ van de \d+ dagen\)', t), 'en welke lift op die route dit seizoen weleens dicht stond'); pg.click('#blad [data-dicht]')
    pg.goto(f'{URL}?test&nu=2026-12-28T14:40:00%2B01:00'); pg.wait_for_selector('#nu .kop h1'); done(pg); ok('Ga uiterlijk om 14:4' in ' '.join(pg.locator('.meld').all_inner_texts()), 'en groot als je echt weg moet'); pg.click('[data-terug]'); ok('Gondel' not in pg.locator('#blad').inner_text() and 'G-Link' in pg.locator('#blad').inner_text(), 'route terug via de G-Link')
    tijd = lambda pg, uur: (pg.goto(f'{URL}?test&nu=2026-12-28T{uur}:00%2B01:00'), pg.wait_for_selector('#nu .kop h1'), done(pg), pg.locator('#nu').inner_text())[-1]
    t = tijd(pg, '15:05'); shot(pg, '17-te-laat'); ok('Ga nu meteen richting Alpendorf' in t and 'Ga uiterlijk' not in t, 'na de uiterste tijd: ga nu'); pg.click('[data-terug]'); ok('Je had om 14:4' in pg.locator('#blad').inner_text(), 'en de route zegt dat je al weg had gemoeten'); pg.click('#blad [data-dicht]')
    t = tijd(pg, '15:40'); ok('haalt Alpendorf vandaag niet meer' in t and pg.locator('[data-terug]').count() == 0, 'echt te laat: bus of taxi')
    tijd(pg, '10:30'); pg.click('nav [data-tab=meer]'); pg.click('[data-kl=r]'); pg.click('[data-kl=z]'); pg.click('nav [data-tab=nu]'); t = pg.locator('#nu').inner_text(); shot(pg, '18-alleen-blauw'); ok('Met alleen blauw kom je niet terug in Alpendorf' in t and 'Met rood erbij wel' in t and 'taxi' not in t, 'alleen blauw: het ligt aan je keuze, niet aan de liften')
    # dalafdaling dicht, zoals bij dooi: overdag geen woord erover, 's middags terug met de gondel
    w = World(); w.status = json.loads(json.dumps(allopen)); [x.__setitem__('status', 'closed') for x in w.status['slopes'] if x['name'].startswith('36 ')]; pg = page(w, '2026-12-28T10:30:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Achterjet'); ok('Alpendorf.' not in ' '.join(pg.locator('.meld').all_inner_texts()), 'dalafdaling dicht, genoeg tijd: geen verhaal over de terugweg')
    t = tijd(pg, '14:12'); ok(re.search(r'uiterlijk (om )?14:[23]\d', t, re.I), 'eerder weg, want het laatste stuk gaat met de lift'); pg.click('[data-terug]'); shot(pg, '19-omlaag'); print(pg.locator('#blad').inner_text()[:900]); ok('Met de lift omlaag: G' in pg.locator('#blad').inner_text() and not pg.errors, f'terug met de lift omlaag {pg.errors}')
    # 4. gps in de lift
    l = next(l for l in net['lifts'] if l['nm'] == 'Buchaubahn'); at = lambda f: {'latitude': l['g'][0][0] + (l['g'][-1][0] - l['g'][0][0]) * f, 'longitude': l['g'][0][1] + (l['g'][-1][1] - l['g'][0][1]) * f, 'accuracy': 12}
    w = World(); w.status = allopen; pg = page(w, '2026-12-28T11:00:00%2B01:00', geolocation=at(.3), permissions=['geolocation']); done(pg); pg.click('[data-gps]'); pg.wait_for_timeout(800); print(pg.locator('#nu h1').inner_text(), '|', pg.locator('#nu .kop').inner_text().replace('\n', ' / ')); pg.context.set_geolocation(at(.36)); pg.wait_for_timeout(1200)
    ok(pg.locator('#nu h1').inner_text() == 'Buchaubahn' and 'Herkend met gps' in pg.locator('#nu').inner_text(), 'gps herkent de Buchaubahn')
    pg.reload(); pg.wait_for_function("window.__pw.gps === 'aan'", timeout=15000); ok(pg.locator('#nu h1').inner_text() == 'Buchaubahn', 'na herstart gaat gps vanzelf weer aan')
    pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map.voor', timeout=20000); pg.wait_for_timeout(300); ok(pg.locator('#map canvas').count() == 3, 'gps-stip op dezelfde tekenlaag, dus pistes en liften blijven aan te tikken'); k = pg.locator('#map').bounding_box(); n = 0
    for x in range(40, 380, 30):
        for y in range(80, int(k['height']) - 40, 60):
            if not n: pg.mouse.click(k['x'] + x, k['y'] + y); n += pg.locator('#blad[open]').count()
    ok(n == 1, 'tik op de kaart opent een piste of lift, ook met gps aan')
    pg = page(w, '2026-12-28T11:00:00%2B01:00', geolocation=at(.4), permissions=['geolocation']); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Achterjet'); pg.click('nav [data-tab=kaart]'); pg.click('#plek'); pg.wait_for_function(f"window.__kaart()?.getZoom() === 15 && window.__kaart().distance(window.__kaart().getCenter(), window.__plek([{at(.4)['latitude']}, {at(.4)['longitude']}])) < 60", timeout=8000); ok(True, 'mijn plek op de kaart'); pg.click('nav [data-tab=nu]'); ok(pg.locator('#nu h1').inner_text() == 'Achterjet', 'zelf gekozen lift blijft staan'); pg.click('#nu [data-kies]'); pg.click('#blad [data-gps]'); pg.wait_for_function("document.querySelector('#nu h1').innerText === 'Buchaubahn'", timeout=8000); ok(not pg.errors, f'via Wijzig weer op gps {pg.errors}')
    VEEG = "d => { for (const [n, y] of [['touchstart', 300], ['touchmove', 300 + d], ['touchend', 300 + d]]) document.querySelector('.bkop h1').dispatchEvent(Object.assign(new Event(n, { bubbles: true }), { touches: [{ clientY: y }], changedTouches: [{ clientY: y }] })); }"
    pg.click('#nu [data-kies]'); pg.evaluate(VEEG, 30); een = pg.locator('#blad[open]').count(); pg.evaluate(VEEG, 120); ok(een == 1 and pg.locator('#blad[open]').count() == 0, 'omlaag vegen sluit het blad, een klein stukje niet')
    # 5. zonder bronnen
    w = World(); w.offline = True; pg = page(w, '2026-12-28T11:00:00%2B01:00'); pg.wait_for_timeout(1500); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Buchaubahn'); t = pg.locator('#nu').inner_text(); shot(pg, '12-offline'); ok('ik weet niet wat open is' in t and 'zonder wolken gerekend' in t and pg.locator('.kaartje').count() >= 1, 'zonder bronnen eerlijk en bruikbaar')
    LIFT = "(window.__lift(window.__pw.net.lifts.findIndex(l => l.nm === 'Hirschkogelbahn')), document.getElementById('blad').innerText)"
    t = pg.evaluate(LIFT); ok('Ik weet niet of hij open is' in t and 'Klopt niet' not in t and pg.locator('#blad [data-own]').all_inner_texts() == ['Hij is open', 'Hij is dicht'], 'status onbekend: je kunt zelf open of dicht kiezen'); pg.click('#blad [data-own=closed]'); t = pg.evaluate(LIFT); ok('Dicht volgens jou' in t and pg.locator('#blad [data-own]').all_inner_texts() == ['Klopt niet: hij is open'], 'en dat telt'); pg.click('#blad [data-own=open]'); ok('Open volgens jou' in pg.evaluate(LIFT) and not pg.errors, f'en je kunt het terugdraaien {pg.errors}')
    # 5b. stand van vandaag en de liften draaien: dan mag 'open' wel
    w = World(); pg = page(w, '2026-12-25T11:00:00%2B01:00'); done(pg); t = pg.evaluate("(window.__lift(window.__pw.net.lifts.findIndex(l => l.nm === 'Achterjet')), document.getElementById('blad').innerText)"); ok('Open, stand van vandaag 09:41' in t, 'overdag met een verse stand: open'); pg.click('#blad [data-dicht]'); pg.click('nav [data-tab=meer]'); ok('liften zijn open' in pg.locator('#meer').inner_text(), 'en hoeveel liften open zijn'); pg.close()
    w = World(); pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); t = pg.evaluate("(window.__lift(window.__pw.net.lifts.findIndex(l => l.nm === 'Achterjet')), document.getElementById('blad').innerText)"); ok('Van vandaag is er nog geen liftstand. Vrijdag 09:41 was hij open' in t, f'oude stand: zegt hoe het toen was: {t[:120]!r}')
    # 6. 's avonds
    w = World(); pg = page(w, '2026-12-27T21:00:00%2B01:00'); done(pg); shot(pg, '13-avond'); ok('vooruitblik voor maandag' in pg.locator('#nu').inner_text(), 'vooruitblik in de avond'); pg.click('#nu [data-kies]'); t = pg.locator('#blad').inner_text(); shot(pg, '21-avond-liften'); ok('De liften zijn nu dicht' in t and 'was dicht' in t and not re.search(r'\bopen\b', t), "'s avonds staat er nergens dat een lift open is"); pg.click('#blad [data-dicht]'); t = pg.evaluate("(window.__lift(window.__pw.net.lifts.findIndex(l => l.nm === 'Achterjet')), document.getElementById('blad').innerText)"); shot(pg, '22-avond-lift'); ok('De liften zijn nu dicht. Vrijdag 09:41 was hij open' in t.replace('\n', ' ') and 'Klopt niet' not in t, f'en bij een lift hoe het toen was: {t[:120]!r}'); pg.click('#blad [data-dicht]'); pg.click('nav [data-tab=meer]'); t = pg.locator('#meer').inner_text(); shot(pg, '20-meer-avond'); ok('Vooruitblik voor maandag 10:00' in t and 'Vandaag' not in t and 'liften zijn open' not in t, 'ook het weer in Meer zegt van welke dag het is')
    # 7. echt zonder bereik: na één keer laden moet de hele app uit het geheugen komen, ook de zon voor een andere dag
    def eigen(url, world):
        c = b.new_context(viewport={'width': 390, 'height': 844}, locale='nl-NL'); pg = c.new_page(); pg.errors = []; pg.on('pageerror', lambda e: pg.errors.append(str(e))); c.route(lambda u: not u.startswith('http://127.0.0.1'), world)
        pg.goto(url); done(pg); pg.wait_for_function('navigator.serviceWorker.controller', timeout=30000); return pg
    w = World(); w.status = allopen; s1 = serve(ROOT); url = f'http://127.0.0.1:{s1.server_port}/?nu=2026-12-'; pg = eigen(url + '28T11:00:00%2B01:00', w); s1.shutdown(); s1.server_close(); w.offline = True   # de server is nu echt weg
    pg.add_init_script("const f = window.fetch; window.fetch = (u, o) => new URL(u.url || u, location.href).origin === location.origin ? f(u, o) : Promise.reject(new TypeError('geen bereik'))")   # WebKit gaat met een service worker langs onze nagemaakte antwoorden, dus ook hier dicht
    pg.goto(url + '29T11:00:00%2B01:00'); pg.wait_for_selector('#nu h1', timeout=15000); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Buchaubahn'); t = pg.locator('#nu').inner_text()
    ok(pg.locator('.kaartje').count() == 3 and 'De liftstand is van vrijdag 09:41' in t, 'zonder bereik start de app met de laatste liftstand, en zegt dat die oud is'); ok('nog niet berekend' not in t, 'zon voor morgen, zonder bereik berekend')
    pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map.voor', timeout=15000); ok(pg.locator('#map canvas').count() == 3 and not pg.errors, f'kaart werkt offline {pg.errors}')
    # 8. nieuwe versie: de eerste keer nog helemaal oud, de keer daarna helemaal nieuw
    with tempfile.TemporaryDirectory() as d:
        for f in ('index.html', 'app.css', 'sw.js', 'manifest.webmanifest', 'js', 'data', 'vendor', 'icons', 'tools'): (shutil.copytree if (ROOT / f).is_dir() else shutil.copy)(ROOT / f, Path(d) / f)
        s2 = serve(d); url = f'http://127.0.0.1:{s2.server_port}/?nu=2026-12-28T11:00:00%2B01:00'; w = World(); pg = eigen(url, w)
        a = Path(d) / 'js/app.js'; a.write_text(a.read_text().replace('In welke lift zit je?', 'Nieuwe versie')); k = Path(d) / 'js/core.js'; k.write_text(k.read_text() + "\nexport const NIEUW = 1;\n"); subprocess.run(['node', f'{d}/tools/versie.mjs'], check=True, stdout=subprocess.DEVNULL)
        now = lambda: (pg.locator('#nu h1').inner_text() == 'Nieuwe versie', pg.evaluate("import('./js/core.js').then(m => 'NIEUW' in m)")); V = lambda: [x for x in pg.evaluate('caches.keys()') if x.startswith('pistewijs-')]; old = V()
        pg.goto(url); done(pg); one = now()
        for _ in range(100):
            if V() != old and len(V()) == 1: break
            pg.wait_for_timeout(100)
        pg.goto(url); done(pg); ok(one == (False, False) and now() == (True, True) and not pg.errors, f'nieuwe versie komt binnen, oud en nieuw lopen niet door elkaar {one} {now()} {pg.errors}'); s2.shutdown()
    # 9. pistekaart: van voren is de standaard, van boven een laag erbij. De zon loopt mee en alles blijft aan te tikken
    w = World(); w.status = allopen; pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Flying Mozart 2'); pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map.voor', timeout=20000); pg.wait_for_timeout(300); shot(pg, '24-pistekaart')
    PLEK = "nm => { const m = window.__kaart(), l = window.__pw.net.lifts.find(l => l.nm === nm), [a, b] = [l.k2[0], l.k2.at(-1)].map(p => m.latLngToContainerPoint(p)); return [a.x, a.y, b.x, b.y]; }"
    a = pg.evaluate(PLEK, 'Flying Mozart 2'); alp, fl = pg.evaluate(PLEK, 'Gondel Alpendorf'), pg.evaluate(PLEK, 'Achterjet'); ok(a[3] < a[1] and fl[0] < a[0] < alp[0], 'bergstation boven dalstation, Flachau links en Alpendorf rechts, zoals op de borden')
    ok(pg.locator('#map canvas').count() == 3, 'tekening, zonlaag en één laag met lijnen'); k = pg.locator('#map').bounding_box(); pg.mouse.click(k['x'] + (a[0] + 3 * a[2]) / 4, k['y'] + (a[1] + 3 * a[3]) / 4); ok(pg.locator('#blad[open]').count() == 1, 'tik op de getekende kaart opent een lift of piste'); pg.click('#blad [data-dicht]')
    ZON = "() => { const c = document.querySelectorAll('#map canvas')[1], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 404) s += d[i]; return [c.width, s]; }"
    z = [pg.evaluate(ZON)]; pg.evaluate("() => { const u = document.getElementById('uur'); u.value = 13; u.dispatchEvent(new Event('input', { bubbles: true })); }"); pg.wait_for_timeout(700); z.append(pg.evaluate(ZON)); ok(z[0] != z[1] and z[0][0] > 500, f'zon en schaduw schuiven mee {z}')
    pg.click('#speel'); pg.wait_for_function("document.getElementById('klok').value === '16:30' && document.getElementById('speel').getAttribute('aria-label') === 'Speel de dag af'", timeout=20000); ok(True, 'de dag afspelen stopt vanzelf aan het eind')
    pg.click('[data-laag=boven]'); pg.wait_for_selector('#map img.leaflet-image-layer', timeout=10000); shot(pg, '25-van-boven'); a = pg.evaluate(PLEK, 'Achterjet'); ok(pg.locator('#map.voor').count() == 0 and pg.locator('#map canvas').count() == 1, 'de kaart van boven als laag'); pg.reload(); pg.wait_for_selector('#nu h1'); done(pg); pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map img.leaflet-image-layer', timeout=15000); ok(pg.locator('[data-laag=boven]').get_attribute('aria-pressed') == 'true', 'de gekozen laag blijft bewaard'); pg.click('[data-laag=voor]'); pg.wait_for_selector('#map.voor', timeout=20000); ok(pg.locator('#map img.leaflet-image-layer').count() == 0 and not pg.errors, f'en terug {pg.errors}'); pg.close()
    # 10. webcam: telt met het tijdstip van het beeld, en alleen als het vers is
    def beeld_en(c, wolk=20, lift='Flying Mozart 2'):
        w = World(); w.status = allopen; w.weather = weather(wolk); w.camera = c; pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click(f'#blad >> text={lift}'); pg.wait_for_timeout(200); return pg, pg.locator('#nu').inner_text()
    pg, t = beeld_en(cam('mist', '09:50')); shot(pg, '26-webcam-mist'); ok('Mist of lage wolken op de berg' in t and 'webcam 10:50' in t and 'Bewolkt, weinig zon' in t, 'webcam ziet mist: dan geen verhaal over zon, ook al zegt het weerbericht van wel'); ok('% zon' not in t and 'Volop zon' not in t, 'ook niet bij de lagere pistes'); pg.close()
    pg, t = beeld_en(cam('mist', '09:50'), 100, 'Powder Shuttle'); shot(pg, '26b-mist-verderop'); ok('Shuttleberg' in t and 'Misschien mist' in t, 'mist bij de webcam is verderop een misschien'); ok('Vanaf ongeveer' not in t, 'een beeld dat vervalt maakt een andere kant niet beter'); pg.close()
    pg, t = beeld_en(cam('zon', '09:50', True), 95); shot(pg, '27-webcam-zon'); ok('Zon op de berg, mist in het dal' in t and '% zon' in t + ' % zon' * ('Volop zon' in t) and 'volgens het weerbericht' not in t, 'webcam ziet zon boven de mist'); ok(not pg.errors, f'geen fouten {pg.errors}'); pg.close()
    pg, t = beeld_en(cam('zon', '08:30'), 95); ok('webcam' not in t and 'Bewolkt' in t and 'volgens het weerbericht' in t.lower(), 'een beeld van anderhalf uur oud telt niet meer'); pg.close()
    # 11. wolken op de kaart: plaatselijk, met de schuif mee, en vergeleken met de webcam
    def kaart(c, wolk=20, plekken=None):
        w = World(); w.status = allopen; w.weather = weather(wolk, plekken=plekken); w.camera = c; pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Flying Mozart 2'); pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map.voor', timeout=20000); pg.wait_for_timeout(300); return pg
    KLEUR = "([la, lo]) => { const p = window.__plek([la, lo]), c = document.querySelectorAll('#map canvas')[1], m = window.__kaart(), r = c.getBoundingClientRect(), q = m.latLngToContainerPoint(p), k = m.getContainer().getBoundingClientRect(), n = 20, d = c.getContext('2d').getImageData((q.x + k.x - r.x) / r.width * c.width - n, (q.y + k.y - r.y) / r.height * c.height - n, 2 * n, 2 * n).data; let t = 0, s = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { s++; t += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); } return t / s; }"
    FL, AL = [47.335, 13.375], [47.315, 13.215]; lucht = lambda pg: pg.locator('#lucht').inner_text()
    pg = kaart(None, 20, [5, 50, 100, 5, 50]); shot(pg, '28-wolken-plaatselijk'); f, a = pg.evaluate(KLEUR, FL), pg.evaluate(KLEUR, AL); ok(f > a + 25, f'bij Flachau kleur van zon en schaduw, bij Alpendorf grijs ({f:.0f} en {a:.0f})'); ok('meeste kans op zon bij Flachau' in lucht(pg) and 'Volgens het weerbericht' in lucht(pg), lucht(pg))
    pg.click('[data-laag=boven]'); pg.wait_for_selector('#map img.leaflet-image-layer', timeout=10000); shot(pg, '29-wolken-van-boven'); ok(not pg.errors, f'ook van boven {pg.errors}'); pg.close()
    pg = kaart(cam('zon', '09:50'), 100); t = lucht(pg); shot(pg, '30-webcam-kaart'); f, a = pg.evaluate(KLEUR, [47.322, 13.347]), pg.evaluate(KLEUR, AL); ok(f > a + 15, f'de webcam telt dichtbij meer dan ver weg ({f:.0f} en {a:.0f})'); ok('Webcam 10:50: meer zon dan voorspeld' in t, t)
    pg.evaluate("() => { const u = document.getElementById('uur'); u.value = 14; u.dispatchEvent(new Event('input', { bubbles: true })); }"); pg.wait_for_timeout(500); t = lucht(pg); ok('Bewolkt. Volgens het weerbericht, maar dat zat er om 10:50 naast' in t, t); pg.click('nav [data-tab=nu]'); ok('Meer zon dan voorspeld' in pg.locator('#nu').inner_text(), 'ook bij Nu'); pg.close()
    pg = kaart(cam('zon', '09:50'), 10); t = lucht(pg); ok('klopt met het weerbericht' in t, t); pg.close()
    w = World(); w.status = allopen; w.weather = []; pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.click('nav [data-tab=kaart]'); pg.wait_for_selector('#map.voor', timeout=20000); ok('Wolken onbekend' in lucht(pg) and not pg.errors, 'zonder weerbericht zegt de kaart dat'); pg.close()
    # 12. waar is het goed: doel, onderweg, storm, en eerlijk over wat niet bekend is
    LIGT = "() => localStorage['pw-ligging'] && window.__pw.sun[window.__pw.now.day]"
    def waar(uur, lift, wx=None, breed=390, **k):
        w = World(); w.status = allopen; w.weather = wx or weather(20); [setattr(w, a, b) for a, b in k.items()]; pg = page(w, f'2026-12-28T{uur}:00%2B01:00'); pg.set_viewport_size({'width': breed, 'height': 844}); done(pg); pg.wait_for_function(LIGT, timeout=30000)
        if lift: pg.click('#nu [data-kies]'); pg.click(f'#blad >> text={lift}'); pg.wait_for_selector('.doel')
        pg.wait_for_timeout(200); return pg, pg.locator('#nu').inner_text(), w
    pg, t, w = waar('11:00', 'Flying Mozart 2'); shot(pg, '31-waar'); ok(pg.locator('.doel').count() == 1 and pg.locator('.gebieden button').count() <= 2, 'één advies en hooguit twee andere gebieden'); ok(any('wind_direction_800hPa' in u for u in w.asked), 'vraagt de windrichting op')
    pg.locator('.gebieden button', has_text='min').first.click(); shot(pg, '32-waarom'); t = pg.locator('#blad').inner_text(); ok('Zo kom je er' in t and 'Weet ik niet' in t and 'hoe lang de rijen zijn' in t, 'zegt wat bekend, verwacht en onbekend is')
    pg.click('#blad [data-doel]'); shot(pg, '33-onderweg'); t = pg.locator('#nu').inner_text(); ok('Op weg naar' in t and 'Eerst dit' in t and pg.locator('#nu .kaartje').count() == 0, 'onderweg alleen de volgende stap'); pg.reload(); pg.wait_for_selector('.doel'); ok('Op weg naar' in pg.locator('#nu').inner_text(), 'onthoudt het doel')
    pg.click('[data-wegkaart]'); pg.wait_for_selector('#map.voor', timeout=20000); pg.click('nav [data-tab=nu]')
    if pg.locator('.doel ~ .lijst [data-lift]').count(): pg.locator('.doel ~ .lijst [data-lift]').click(); ok(pg.locator('.doel').count() == 1, 'volgende lift, volgende stap')
    if pg.locator('[data-geendoel]').count(): pg.click('[data-geendoel]')
    ok(pg.locator('#nu .kaartje').count() >= 1, 'terug naar zelf kiezen'); ok(not pg.errors, f'geen fouten {pg.errors}'); pg.close()
    for breed in (320, 440):
        pg, t, w = waar('11:00', 'Flying Mozart 2', weather(100, -8, wind=(75, 60, 315), val=1.2), breed); shot(pg, f'34-storm-{breed}'); ok(pg.evaluate(KNEL)[0] <= 0 and len(pg.evaluate(KNEL)) == 1, f'storm past op {breed} px'); pg.click('.doel [data-gebied]'); ok(len(pg.evaluate(KNEL)) == 1, 'uitleg ook')
        ok('Windstoten tot 75 km/u uit het noordwesten' in t and 'Sneeuwval verwacht' in t and 'voelt als' in t and 'Vooral zon' not in t, 'storm: sneeuw, wind en kou, geen verhaal over zon'); pg.close()
    pg, t, w = waar('07:15', None, weather(100, -8, wind=(75, 60, 315), val=.5)); shot(pg, '35-ochtend'); ok('in het kort' in t and 'Ochtend' in t and 'Middag' in t and 'cm sneeuw verwacht' in t, 'voor de liften open zijn: de dag in het kort'); pg.close()
    pg, t, w = waar('13:00', 'Starjet 3', weather(20, wind=(60,)), oud=True); ok('waar het waait' in t and 'Weet ik niet' in t and 'uit de wind' not in t, 'kent de weerdienst de windrichting niet, dan zegt de app dat'); pg.close()
    w = World(); w.status = allopen; w.weather = []; pg = page(w, '2026-12-28T13:00:00%2B01:00'); done(pg); ok('Geen weerbericht' in pg.locator('#nu').inner_text(), 'dag zonder weerbericht'); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Starjet 3'); pg.wait_for_selector('.doel'); t = pg.locator('.doel').inner_text(); ok('Weet ik niet: wolken' in t and 'zon tot' not in t.replace('bij een heldere lucht', '') or 'bij een heldere lucht' in t, 'zonder weerbericht geen belofte over zon'); ok(not pg.errors, f'geen fouten {pg.errors}'); pg.close()
    # 13. de stand van het skigebied zelf gaat voor als hij nieuwer is, en zonder weerbericht belooft de app geen zon bij mist
    eigen_stand = lambda tijd: {'fetched_at': f'2026-12-28T{tijd}:00+01:00', 'lifts': [{'name': 'Strassalmbahn', 'status': 'open'}], 'slopes': []}
    for tijd, stand, woord in (('10:50', '10:50', 'Open'), ('08:00', '09:41', 'Dicht')):
        w = World(); w.status = {**status, 'fetched_at': '2026-12-28T09:41:00.123456+01:00'}; w.stand = eigen_stand(tijd); pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.wait_for_timeout(300); pg.evaluate("window.__lift(window.__pw.net.lifts.findIndex(l => l.nm === 'Strassalmbahn'))"); t = pg.locator('#blad').inner_text(); ok(f'{woord}, stand van vandaag {stand}' in t, f'stand van {tijd} tegen 09:41: {woord}, van {stand}')
        ok(f'Liftstand van vandaag {stand}' in pg.locator('#nu').inner_text() and not pg.errors, f'ook onderaan {pg.errors}'); pg.close()
    w = World(); w.status = allopen; w.weather = []; w.camera = cam('mist', '10:50'); pg = page(w, '2026-12-28T12:00:00%2B01:00'); done(pg); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Buchaubahn'); pg.wait_for_selector('.doel'); t = pg.locator('#nu').inner_text(); shot(pg, '36-mist-zonder-weerbericht')
    ok('Vooral zon' not in t and 'Mist' in t and 'null' not in t and 'Geen weerbericht, wel de webcam' in t and not pg.errors, f'mist op de webcam en geen weerbericht: geen zon beloven {pg.errors}'); pg.close()
    # 14. startscherm: vanaf je slaapplek, met reistijd. En een tweede weerbericht als Open-Meteo niet antwoordt
    for breed, dorp in ((320, 'Alpendorf'), (390, 'Kleinarl')):
        w = World(); w.status = allopen; pg = page(w, '2026-12-28T10:30:00%2B01:00'); done(pg); pg.evaluate(f"(localStorage.setItem('pw-base', JSON.stringify('{dorp}')), localStorage.removeItem('pw-weer'))"); w.weather = []; w.met = met(uur=9); pg.set_viewport_size({'width': breed, 'height': 844}); pg.reload(); done(pg); pg.wait_for_function('window.__pw.wxMet'); pg.wait_for_timeout(300); t = pg.locator('#nu').inner_text(); shot(pg, f'37-start-{breed}')
        ok(f'Nu, vanaf {dorp}' in t and re.search(r'Ongeveer \d+( of \d+)? min reizen, zonder rijen', t), f'startscherm zegt vanaf waar en hoe lang: {dorp}'); ok(pg.evaluate(KNEL)[0] <= 0 and len(pg.evaluate(KNEL)) == 1, f'past op {breed} px'); ok('Weer van MET Norway' in t and '10% bewolkt' in t and 'null' not in t and 'NaN' not in t, 'tweede weerbericht, met de naam erbij')
        ok(len([u for u in w.asked if 'api.met.no' in u]) == 8, 'één keer opgehaald voor acht plekken')
        pg.click('nav [data-tab=meer]'); t = pg.locator('#meer').inner_text(); shot(pg, f'38-meer-{breed}'); ok('km/u' not in pg.locator('.cijfers').inner_text() and 'cm' not in pg.locator('.cijfers').inner_text() and 'komt van MET Norway' in t, 'geen 0 km/u of 0 cm als het onbekend is')
        pg.click('nav [data-tab=nu]'); pg.click('#nu [data-kies]'); pg.click('#blad >> text=Flying Mozart 2'); pg.wait_for_selector('.doel'); t = pg.locator('.doel').inner_text(); ok('waar het waait' in t and 'hoeveel sneeuw er viel' in t and not pg.errors, f'en zegt wat hij dan niet weet {pg.errors}'); pg.close()
    w = World(); w.status = allopen; w.weather = weather(60); w.camera = cam('mist', '10:55'); pg = page(w, '2026-12-28T12:10:00%2B01:00'); done(pg); paren = 0
    for uur in ('11:00', '12:10', '13:10'):
        for dorp in net['base']:
            pg.evaluate(f"localStorage.setItem('pw-base', JSON.stringify('{dorp}'))"); pg.goto(f'{URL}?test&nu=2026-12-28T{uur}:00%2B01:00'); pg.wait_for_selector('#nu h1'); done(pg); pg.wait_for_timeout(120)
            for li in pg.locator('.uren li').all_inner_texts():
                if re.search(r'^(?!Vooral|Een|In|Veel|Zon).* of ', li, re.M): paren += 1; assert 'min reizen' in li, (dorp, uur, li)
    ok(paren > 0 and not pg.errors, f'twee gebieden genoemd: altijd met reistijd, ook als het eerste vlakbij is ({paren} keer)'); pg.close()
    w = World(); w.status = allopen; w.met = met(); pg = page(w, '2026-12-28T11:00:00%2B01:00'); done(pg); pg.wait_for_function('window.__pw.wx'); ok(not any('api.met.no' in u for u in w.asked) and 'MET' not in pg.locator('#nu').inner_text(), 'antwoordt Open-Meteo, dan vraagt de app niets aan MET Norway')
    w.weather = []; oud = "u => { const o = JSON.parse(localStorage['pw-weer']); o.t = Date.now() - u * 36e5; localStorage['pw-weer'] = JSON.stringify(o); }"
    for u, m in ((3, False), (7, True)): pg.evaluate(oud, u); pg.reload(); done(pg); pg.wait_for_function('window.__pw.err.weer' if not m else 'window.__pw.wxMet'); pg.wait_for_timeout(300); ok(any('api.met.no' in x for x in w.asked) == m and pg.evaluate('window.__pw.wxMet') == m, f'een bericht van Open-Meteo van {u} uur oud: {"liever MET Norway" if m else "nog goed genoeg"}')
    pg.close(); b.close()
print('schermtest geslaagd')
