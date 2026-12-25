# Pistewijs

Web-app voor Snow Space Salzburg (Flachau, Wagrain, St. Johann-Alpendorf) en Shuttleberg. Je zit in de lift en wilt weten: waar nu heen?

- **Nu**: hooguit drie afdalingen vanaf je lift, met de reden erbij (zon, sneeuw, kans op een rij, al gedaan).
- **Lunch**: hutten die je kunt bereiken, met zon en bediening aan tafel bovenaan.
- **Kaart**: pistes, open en dichte liften, zon en schaduw per half uur.
- **Terugweg**: de app begint er pas over als de tijd krap wordt of een lift op de terugweg dicht is.

Alles draait in de browser. Er is geen server, geen account en geen API-sleutel. Je locatie verlaat je telefoon niet.

## Op je iPhone zetten

Open de link in Safari, tik op Deel en kies **Zet op beginscherm**. Open de app één keer met wifi, daarna werkt hij ook zonder bereik.

## Zelf draaien

```bash
python3 -m http.server 8000          # en open http://localhost:8000
node test/core.test.mjs              # rekenregels, met -v zie je alle voorstellen
python3 test/scherm_test.py          # schermtest (Playwright, numpy en Pillow nodig)
BROWSER=webkit python3 test/scherm_test.py   # hetzelfde in de motor van Safari
```

Een ander tijdstip bekijken: `?nu=2026-12-28T12:00:00%2B01:00` achter de link.

## Gegevens

| Wat | Bron | Licentie |
|---|---|---|
| Pistes, liften, hutten (`data/net.json`) | © OpenStreetMap contributors, OpenSkiData, via [SlopePlan open data](https://github.com/srgal/slopeplan-data) | ODbL 1.0 |
| Liftstand | [LiftRadar](https://liftradar.eu) | CC BY 4.0 |
| Weer | [Open-Meteo](https://open-meteo.com) | CC BY 4.0, gratis voor niet-commercieel gebruik |
| Hoogtemodel | Terrain Tiles (Mapzen) op AWS | zie de bronvermelding daar |
| Kaartbibliotheek (`vendor/`) | Leaflet 1.9.4 | BSD-2 |

`data/net.json` is een afgeleide database en valt onder de ODbL. Opnieuw maken: `python3 tools/build_data.py <map van slopeplan-data>`.

## Beperkingen

De app is alleen voor geopende pistes en zegt niets over lawinegevaar. De borden en het personeel in het skigebied gaan altijd voor.
