# Pistewijs: afspraken voor wie hieraan verder bouwt

Statische web-app (HTML, CSS, ES-modules, geen buildstap), gemaakt voor de iPhone. Taal van de app: Nederlands.

## Wat de gebruiker wil
1. Improviseren in de lift: "waar is het goed, en is het dat nog als ik er ben?". Eerst een gebied, dan pas een piste. 's Ochtends een dagverwachting, 's middags de rest van de middag. Een vast dagplan is bijzaak. De app moet elke week en elk seizoen werken, niet alleen deze.
2. Zon, sneeuw, kans op een rij en nieuwe pistes tellen allemaal mee, maar het scherm blijft rustig: hooguit drie voorstellen, de rest achter een knop of op de kaart.
3. De terugweg is bijzaak: pas een half uur van tevoren één regel (`warn`), en groot als je echt weg moet of als een lift op de terugweg dicht is. Bovenaan staat wat nu telt: zon, dichte liften, drukte.
   Op de kaart is de pistekaart van voren de standaard en de kaart van boven een laag. Geen luchtfoto's.
4. Lunch: goed eten, niet te duur, gezellig, en liever bediening aan tafel dan een zelfbedieningsbuffet.
5. **Niets verzinnen**, en wel alles gebruiken wat we weten (zon, wolken, sneeuwval, wind, kou, rijen). Geen wachttijden in minuten zolang niemand ze meet. Weet de app iets niet, dan zegt hij dat.
6. Makkelijk te delen via een link. Geen account, geen server, niets dat op een laptop moet draaien.

## Opbouw
- `js/core.js`: netwerk, status, afdalingen, terugweg, knelpunten, lunch, gps. Zuivere functies, draait ook in Node. Aannames staan in `RULES`.
- `js/gebied.js`: waar is het goed? Vijf gebieden, beoordeeld over het uur na aankomst, met reistijd en terugweg. Zuivere functies, aannames in `WEEG`. Onbekend is `null` en telt in het cijfer voor elk gebied als gemiddeld; `onbekend()` in `js/app.js` zet het op het scherm. `dag()` maakt het startscherm: het eerste dagdeel vanaf de slaapplek, het volgende vanaf het gebied van daarvoor.
- `js/terrain.js`: hoogtemodel, zonnestand, schaduw, luwte per windrichting (`luwte`) en reliëfkaart.
- `js/pano.js`: de getekende pistekaart, schuin van voren vanuit het noorden (Flachau links). Tekent berg, bos en dorpen uit het hoogtemodel en `data/bos.png` en geeft elk punt een plek op die tekening (`plek`, `kabel`). Leaflet weet niet beter dan dat het gewone coördinaten zijn. Niets is verschoven: bij deze kijkhoek valt geen piste achter een berg.
- `tools/webcam.py`: leest zon, wolken en mist uit de webcam. Draait via `.github/workflows/webcam.yml` (november t/m april): één start leest elke 20 minuten, tot 17:00 of tot GitHubs grens van 6 uur, en zet alleen de uitkomst in de branch `metingen`.
- `tools/liftstand.py`: leest wat open is van www.snow-space.com/openlifts, in dezelfde taak als de webcam, en schrijft `stand.json` in de branch `metingen`. Nieuwer dan LiftRadar? Dan gaat hij voor (`volgorde()` in `js/app.js`), en LiftRadar vult aan wat er niet op staat. Alleen tussen 08:20 en 15:35: 's avonds staat daar alles op dicht, en dat zegt niets over morgen.
- `logboek.csv` in de branch `metingen`: per ronde wat de webcam zag en welke liften dicht waren, het hele seizoen. Bedoeld om na te rekenen of het weerbericht en de keuzes van de app kloppen.
- `tools/bos.py`: maakt `data/bos.png` uit ESA WorldCover.
- `js/gpx.js`: meet wachttijden per lift uit een GPX-bestand van een skidag. Zuivere functies, aannames in `WAIT`.
- `js/app.js`: scherm, gegevens ophalen, opslag in localStorage (sleutels beginnen met `pw-`).
- `tools/build_data.py`: maakt `data/net.json`. Hier staat ook de vertaling van oude OSM-nummers naar de officiële pistenummers en LiftRadar-namen, en wat we van hutten weten (met bron).
- `app.css` en `index.html`: vorm. De iconen staan als `<symbol id="i-…">` in `index.html`, zelf getekend; in de code zet `ic('naam')` ze neer.
- `sw.js`: offline. De app komt altijd uit het geheugen van de telefoon, in één versie tegelijk. Nieuw bestand toegevoegd? Zet het in `APP`.
- `tools/versie.mjs`: zet in `sw.js` de versie die bij de inhoud hoort. Draai dit na elke wijziging aan de app, anders blijven telefoons op de oude versie. De test controleert het.

## Regels
- Zeg alleen dat een lift open is als de liften draaien en de stand van vandaag is (`vers()`). Anders: hoe het toen was, en wanneer.
- Vorm: één ding springt eruit, het advies bovenaan in de lucht (`held()`, kleur volgt het weer via `hemel()`; weet de app het weer niet, dan grijs en zonder zon). Daaronder wit met dunne lijnen, geen kaartjes om alles heen. Zon per half uur staat als staafjes (`staven()`), gestreept als de wolken niet bekend zijn. Per scherm hooguit één zwarte knop.
- Kleur betekent altijd iets: blauw, rood en zwart zijn pistes, geel is zon, oranje is let op, rode tekst is dicht. Knoppen zijn zwart (de belangrijkste) of grijs. Knoppen zijn minstens 48 px hoog, voor handschoenen.
- Op een iPhone loopt de pagina soms door achter de statusbalk en begint hij soms eronder: werk met `--boven` en `--onder`, niet met vaste maten. De schermtest kijkt op 320, 375 en 440 px of alles past en of namen op de kaart niet over elkaar vallen.
- Kleuren in de data: `b` blauw, `r` rood, `z` zwart. Let op: "blue" en "black" beginnen allebei met een b, dat ging al eens mis.
- Draai na elke wijziging `node test/core.test.mjs` en `python3 test/scherm_test.py`, en bekijk een schermafbeelding.
- LiftRadar vraagt om hooguit één keer per uur op te halen. De bestanden `.details.json` en `history/….lifts.json` zijn daar experimenteel en kunnen veranderen. De geschiedenis haalt de app één keer per dag op.
- Zet in de code en de data niets persoonlijks: de repository is openbaar.
- Neem geen code over uit projecten zonder licentie.
- De app is alleen voor geopende pistes. Geen off-piste routes en geen uitspraken over lawineveiligheid.

## Bekende gaten
- **Hutten**: uitgezocht op 25-12-2026, zie `HUTS` in `tools/build_data.py`. Van 28 van de 69 is de bediening bekend, van 7 de prijs. Bronnen spraken elkaar tegen of zeiden niets over de bediening van onder andere de Sonnalm, Edelweißalm, Gifthütte, Franzl Alm, Hachaualm, Griessenkarhaus en Winklalm. Prijzen en rustdagen verouderen: volgend seizoen opnieuw nakijken. skiresort.com, skiresort.info en bergfex.at weren automatische bezoekers, die kun je alleen met de hand bekijken.
- De plek van de Lisa Alm komt van een reissite en klopt met de hoogte en de pistes, maar is niet gemeten.
- **Netwerk**: deze stukken blauw staan op de officiële kaart, maar niet in OpenStreetMap: 30 van de Sonntagskogel naar de Hirschkogel, een deel van 10, een deel van L onder de Birkhahnalm en de Family Run Bubble op 1610 m. Met alleen blauw aangevinkt mist de app daar een weg. Hij verzint er geen.
- **Lift omlaag** (`af` in de data): alleen als er op ski's geen weg naar huis is, bijvoorbeeld met een dichte dalafdaling. Welke liften dat mogen, komt van de ritprijzen op snow-space.com. Bij de Shuttleberg zijn het volgens shuttleberg.com alleen de Champion en de Sunshine Shuttle.
- **Sluitingstijd** (`tijden()` in `js/core.js`): 16:00, vanaf 1 februari 16:15. Volgens de sites geldt dat voor alle liften. Of een verbindingslift in het echt eerder de laatste rit heeft, staat alleen bij de lift zelf.
- **Liftstand**: snow-space.com noemt drie pistes van de Shuttleberg twee keer, met een andere stand (Family Run Champion, Bubble en Schüttalm, op 26-12-2026). Die zijn dan onbekend. Niet op die pagina: de Hahnbaumlift met zijn pistes en een paar losse stukken, daar geldt LiftRadar.
- Oefenweides en een paar verbindingen (4 km samen) hebben geen status bij LiftRadar en blijven "onbekend". `4a/23a Piste Grafenberg Schlepplift` en `Umfahrung Hahnbaumalm` staan wel bij LiftRadar, maar hebben geen lijn op de kaart.
- **Zon**: bomen en gebouwen tellen niet mee. Vergeleken met een ander hoogtemodel is 96% van de uren gelijk, met een webcambeeld 86%. Getoetst op gemeten zonneschijn van GeoSphere (Radstadt, St. Veit, Großarltal, Obertauern, 8 december 2025 t/m 24 maart 2026, per 10 minuten, heldere dagen): 96% van 20.738 tijdvakken gelijk, per station 94 tot 98%. De fouten zitten rond het moment dat de zon opkomt of achter een berg verdwijnt, en meestal zegt de app dan schaduw terwijl er nog of al zon is. Die stations staan niet op een piste.
- **Webcam**: één camera, op ongeveer 1.850 m boven Wagrain. Getoetst op 78 beelden van 5 t/m 25-12-2026; lage wolken noemt hij soms mist. Gaat voor op het weerbericht, met het tijdstip van het beeld, tot een uur na de opname. Tot 5 km van de camera helemaal, op 15 km niet meer: dat is een aanname. GitHub start de taak vaak te laat of niet (op 26-12-2026 de hele ochtend niet). Met de hand: Actions, Webcam, Run workflow.
- **Gebieden** (`js/gebied.js`): de gewichten in `beoordeel` en de grenzen in `WEEG` zijn gekozen, niet geijkt. De luwte volgt alleen uit de vorm van de bergen tot 1,2 km tegen de wind in, met de wind op 800 hPa (ongeveer 1.950 m); nooit vergeleken met een windmeting. Lokale wind zoals föhn in een dal kent de app niet. Mist weet hij alleen binnen 8 km van de webcam.
- **Seizoen**: de webcamtaak draait van november tot en met april. GitHub zet geplande taken uit na 60 dagen zonder activiteit in de repository: kijk in november bij Actions, Webcam, of hij aanstaat. Staat hij stil, dan zegt de app dat bij Meer en gebruikt hij alleen het weerbericht. Aan het seizoen vast zitten alleen de openingsdagen en prijzen van hutten en `vroeg` van liften, in `data/net.json`.
- **Wolken** (`wolken()` in `js/app.js`): weerbericht van vijf plekken (`PLEKKEN`), ertussen geschat naar afstand. De kaart kleurt bewolkt grijs en de app zegt het als webcam en weerbericht meer dan 0,3 verschillen. Hoe goed het weerbericht de verschillen binnen het gebied raakt, is nog niet gemeten.
- **Tweede weerbron** (`metWeer()` in `js/core.js`, `loadWeather()` in `js/app.js`): antwoordt Open-Meteo niet en is het laatste bericht ouder dan 6 uur (gekozen), dan vraagt de app MET Norway. Die mag bij weinig verkeer rechtstreeks uit de browser, met hooguit 4 decimalen, zonder extra headers en met bronvermelding. Hij geeft hier geen windstoten en geen wind op hoogte, en niets over gisteren: wind, gevallen sneeuw en het oordeel over de sneeuw blijven dan onbekend. Welke van de twee het hier beter heeft, is niet gemeten. Nog niet gebruikt: GeoSphere (`tawes-v1-10min`) geeft elke 10 minuten gemeten zon, wind en temperatuur, ook vanuit de browser. Radstadt ligt 5 km van Flachau en St. Veit 3 km van Alpendorf, allebei in het dal.
- **Andere camera's**: Gernkogel is feratel, en die verbiedt automatisch uitlezen. De Shuttleberg heeft eigen camera's op shuttleberg.com: filmpjes van 8 MB, soms een half uur oud. Bekeken op 25 en 26-12-2026, te weinig beelden overdag om zon, wolken en mist te ijken, dus niet gebruikt. Ze spraken de webcam wel tegen: zon in het dal bij de Lumberjack, mist bij Flying Mozart 2. Daarom heet mist verder dan 3 km van de webcam "misschien" (`verderop`).
- **Satelliet** (Open-Meteo, gemeten straling) is geprobeerd en afgevallen: ziet sneeuw aan voor wolken, of loopt twee uur achter.
- Reistijden rekenen met gemiddeld 4,5 m/s op de piste en 2 minuten per lift. Nog niet geijkt op echte afdalingen.
- **Wachttijden uit GPX** zijn alleen getest met nagemaakte sporen (`test/skidag.mjs`), daar zit de meting er hooguit een halve minuut naast. Nog niet met een echt spoor van een skidag. Een stop binnen 100 m van het dalstation, korter dan 20 minuten, telt als wachten tot je de meting wist.
