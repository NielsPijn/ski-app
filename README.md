# Pistewijs

Web-app voor Snow Space Salzburg (Flachau, Wagrain, St. Johann-Alpendorf) en Shuttleberg. Je zit in de lift en wilt weten: waar nu heen?

- **Nu**: hooguit drie afdalingen vanaf je lift, met de reden erbij (zon, sneeuw, kans op een rij, al gedaan).
- **Weer**: per kant van het gebied en per uur: zon, wolken, sneeuw of regen, en hoe goed het zicht op de toppen is. Met hoe laat het sneeuwt en hoeveel. Weet de app het niet, dan staat er een vraagteken.
- **Kaart**: pistes, open en dichte liften, zon en schaduw per half uur, en waar het dan sneeuwt. Van dichtbij ook de hutten: tik erop voor wat bekend is, met de bron.
- **3D**: een laag op de kaart. Draai om een berg heen, zoom in tot je tussen de bomen op de geprepareerde piste staat, en schuif met de tijd: zon en schaduw, wolken op hun hoogte en sneeuw waar en wanneer die verwacht wordt, vandaag en morgen.
- **Terugweg**: de app begint er pas over als de tijd krap wordt of een lift op de terugweg dicht is. Hij zegt er dan bij welke lift op die route dit seizoen weleens dicht stond. Is de afdaling naar het dal dicht, dan gaat de route met de lift omlaag.
- **Wachttijden**: alleen in minuten als je ze zelf gemeten hebt. Kies op het tabblad Meer een GPX-bestand van een skidag.

Alles draait in de browser. Er is geen server, geen account en geen API-sleutel. Je locatie verlaat je telefoon niet.

## Op je iPhone zetten

Open de link in Safari, tik op Deel en kies **Zet op beginscherm**. Open de app daarna één keer vanaf je beginscherm terwijl je internet hebt: de iPhone bewaart die apart van Safari. Vanaf dan werkt hij ook zonder bereik.

Een nieuwe versie haalt de app op de achtergrond binnen. Je ziet hem de keer daarna dat je de app opent.

## Zelf draaien

```bash
python3 -m http.server 8000          # en open http://localhost:8000
node tools/versie.mjs                # na elke wijziging, anders blijven telefoons op de oude versie
node test/core.test.mjs              # rekenregels, met -v zie je alle voorstellen
python3 test/scherm_test.py          # schermtest (Playwright, numpy en Pillow nodig)
BROWSER=webkit python3 test/scherm_test.py   # hetzelfde in de motor van Safari
```

Een ander tijdstip bekijken: `?nu=2026-12-28T12:00:00%2B01:00` achter de link.

## Gegevens

| Wat | Bron | Licentie |
|---|---|---|
| Pistes, liften, hutten (`data/net.json`) | © OpenStreetMap contributors, OpenSkiData, via [SlopePlan open data](https://github.com/srgal/slopeplan-data) | ODbL 1.0 |
| Bediening, eten, prijs, muziek en tijden van hutten | sites van de hutten, toeristenbureaus en hüttengidsen, per hut vermeld in `tools/build_data.py` | losse feiten, in eigen woorden |
| Liftstand | [snow-space.com](https://www.snow-space.com/openlifts), elke 20 minuten uitgelezen door `tools/liftstand.py` | losse feiten |
| Liftstand (reserve) en liftgeschiedenis | [LiftRadar](https://liftradar.eu) | CC BY 4.0 |
| Weer | [Open-Meteo](https://open-meteo.com) | CC BY 4.0, gratis voor niet-commercieel gebruik |
| Weer (reserve) | [MET Norway](https://api.met.no) | CC BY 4.0 |
| Sneeuwval, regen, zicht en wolkenhoogte | [GeoSphere Austria](https://data.hub.geosphere.at), `nwp-v2-1h-1km` en `nowcast-v1-15min-1km` | CC BY 4.0 |
| Hoogtemodel | Terrain Tiles (Mapzen) op AWS | zie de bronvermelding daar |
| Bos, dorpen en water (`data/bos*.png`) | © ESA WorldCover project 2021, bevat bewerkte Copernicus Sentinel-gegevens | CC BY 4.0 |
| Kaartbibliotheek (`vendor/`) | Leaflet 1.9.4 | BSD-2 |

`data/net.json` is een afgeleide database en valt onder de ODbL. Opnieuw maken: `python3 tools/build_data.py <map van slopeplan-data>`.

## Beperkingen

De app is alleen voor geopende pistes en zegt niets over lawinegevaar. De borden en het personeel in het skigebied gaan altijd voor.
