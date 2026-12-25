# Pistewijs: afspraken voor wie hieraan verder bouwt

Statische web-app (HTML, CSS, ES-modules, geen buildstap), gemaakt voor de iPhone. Taal van de app: Nederlands.

## Wat de gebruiker wil
1. Improviseren in de lift: "waar nu heen?". Een dagplan is bijzaak.
2. Zon, sneeuw, kans op een rij en nieuwe pistes tellen allemaal mee, maar het scherm blijft rustig: hooguit drie voorstellen, de rest achter een knop of op de kaart.
3. Niet over de terugweg beginnen als er nog tijd genoeg is. Wel als het krap wordt, of als een lift op de terugweg dicht is.
4. Lunch: goed eten, niet te duur, gezellig, en liever bediening aan tafel dan een zelfbedieningsbuffet.
5. **Niets verzinnen.** Geen wachttijden in minuten zolang niemand ze meet. Weet de app iets niet, dan zegt hij dat.
6. Makkelijk te delen via een link. Geen account, geen server, niets dat op een laptop moet draaien.

## Opbouw
- `js/core.js`: netwerk, status, afdalingen, terugweg, knelpunten, lunch, gps. Zuivere functies, draait ook in Node. Aannames staan in `RULES`.
- `js/terrain.js`: hoogtemodel, zonnestand, schaduw en reliëfkaart.
- `js/app.js`: scherm, gegevens ophalen, opslag in localStorage (sleutels beginnen met `pw-`).
- `tools/build_data.py`: maakt `data/net.json`. Hier staat ook de vertaling van oude OSM-nummers naar de officiële pistenummers en LiftRadar-namen, en wat we van hutten weten (met bron).
- `sw.js`: offline. De app komt altijd uit het geheugen van de telefoon, in één versie tegelijk. Nieuw bestand toegevoegd? Zet het in `APP`.
- `tools/versie.mjs`: zet in `sw.js` de versie die bij de inhoud hoort. Draai dit na elke wijziging aan de app, anders blijven telefoons op de oude versie. De test controleert het.

## Regels
- Kleuren in de data: `b` blauw, `r` rood, `z` zwart. Let op: "blue" en "black" beginnen allebei met een b, dat ging al eens mis.
- Draai na elke wijziging `node test/core.test.mjs` en `python3 test/scherm_test.py`, en bekijk een schermafbeelding.
- LiftRadar vraagt om hooguit één keer per uur op te halen. Het bestand `.details.json` is daar experimenteel en kan veranderen.
- Zet in de code en de data niets persoonlijks: de repository is openbaar.
- Neem geen code over uit projecten zonder licentie.
- De app is alleen voor geopende pistes. Geen off-piste routes en geen uitspraken over lawineveiligheid.

## Bekende gaten
- Bediening is maar van een paar hutten bekend. Goede bron om verder uit te zoeken: de pagina "gastronomy" van Snow Space Salzburg op skiresort.com, en de huttengids op snow-space.com (5 pagina's).
- Lisa Alm en Almstadl staan niet in OpenStreetMap en dus niet op de kaart. De plek van de Auhofalm is een schatting.
- Panorama Link staat in OSM als eenrichting, hier op twee richtingen gezet. De status van de liften op Shuttleberg komt uit een tweede LiftRadar-bestand en is nog niet gecontroleerd.
- Een paar stukken van piste 2 eindigen los in de data. Daar komt nu geen voorstel uit.
- Reistijden rekenen met gemiddeld 4,5 m/s op de piste en 2 minuten per lift. Nog niet geijkt op echte afdalingen.
- Idee: wachttijden echt meten uit gps-sporen (GPX) van een dag skiën.
