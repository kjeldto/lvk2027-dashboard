# 51e LVK (2027) Dashboard

Deze zip bevat de complete bestandenstructuur om direct op GitHub Pages te zetten:

1. `index.html` – Het interactieve dashboard (Tussenstand, Deelnemers, Tracker, Kaart, Kalender, Bronnen).
2. `data/artists.json` – Alle 60 halvefinalisten inclusief vervanger #52 (*Timo & Dave – Vief menute*, Nieuwstadt).
3. `data/snapshots.json` – Start leeg (`[]`) en wordt dagelijks aangevuld met YouTube- en Spotify-cijfers.
4. `.github/workflows/fetch-stats.yml` – Automatische dagelijkse GitHub Action (10:17 UTC, 11:17 in de Nederlandse winter).
5. `scripts/fetch-youtube.mjs` – Haalt YouTube-views op via de officiële YouTube Data API v3.
6. `scripts/fetch-spotify.mjs` – Haalt Spotify-streams op via de API van MyStreamCount op RapidAPI.
7. `data/spotify-status.json` – Houdt bij welk nummer wanneer is opgehaald en hoeveel tegoed er over is.

## Installatie op GitHub (zonder code)
1. Maak een **Public** repository aan op github.com.
2. Upload alle bestanden uit deze zip (met behoud van de mappen `data/`, `scripts/` en `.github/workflows/`).
3. Voeg onder **Settings -> Secrets and variables -> Actions** de secrets `YOUTUBE_API_KEY` en `RAPIDAPI_KEY` toe.
4. Zet onder **Settings -> Actions -> General -> Workflow permissions** de rechten op **Read and write permissions**.
5. Zet onder **Settings -> Pages** de bron op `main` / `/ (root)`.

## Spotify-cijfers
- Alle nummers met een MyStreamCount-link worden iedere dag opgehaald. Dat kost ongeveer 59 opvragingen per dag, dus ruim 1.800 van de 5.000 per maand.
- Het script laat altijd 4% van het maandtegoed ongebruikt en stopt daarvoor vanzelf, zodat er geen extra kosten ontstaan.
- Bij elke opvraging worden ook de eerdere dagen aangevuld die MyStreamCount kent.
- Wordt het abonnement kleiner, dan verdeelt het script de nummers vanzelf over meerdere dagen.
- **Zelf een run starten:** tabblad **Actions** -> **Dagelijkse streamcijfers** -> **Run workflow**. Een tweede run op dezelfde dag haalt alleen nummers op die nog niet aan de beurt waren.

## YouTube-cijfers
Alle nummers met een video worden iedere dag opgehaald. Vul bij `youtubeVideoId` het video-ID in; een hele YouTube-link werkt ook. Gebruik `-` als er geen video is.

## Finalisten invullen
Zet in `data/artists.json` bij de 20 finalisten `"finalist": false` om naar `"finalist": true`. Zodra er precies 20 zijn ingevuld, toont de tussenstand standaard alleen de finalisten. De stand van alle 60 blijft te kiezen.

## Kaart
De kaart gebruikt het veld `municipality` in `data/artists.json`. Vul daar de officiële gemeentenaam in, precies zoals in `data/gemeenten.json`. Nummers met `-` tellen niet mee op de kaart en worden er apart vermeld. De grenzen komen van het Kadaster via PDOK.

## Na de finale
De laatste ophaling is op 30 januari 2027 (`LAST_DAY` in `.github/workflows/fetch-stats.yml` en `assets/app.js`). Daarna wordt er niets meer opgehaald, ook niet met de knop, en toont het dashboard de eindstand. Het abonnement op RapidAPI stopt hiermee niet: dat moet je zelf opzeggen.

## Opmaak
`assets/style.css` is een vooraf gemaakt opmaakbestand. De programmacode staat in `assets/app.js`. Voer na wijzigingen in `index.html` of `assets/app.js` het script `assets/build-css.sh` uit.

## Installeren als app

De website kan als app op het beginscherm worden gezet. `manifest.webmanifest` bevat naam, kleuren en iconen; `sw.js` bewaart de laatst geladen pagina's en cijfers voor gebruik zonder internet. Met internet krijgt de bezoeker altijd de nieuwste versie.

## Feestmodus

Van een uur voor tot zes uur na de start van elke halve finale en de finale verandert de kop in een podium. Na de finale: zet bij de winnaar in `data/artists.json` de regel `"winner": true,` onder `"finalist"`. Dan verschijnt de winnaar in de kop, met confetti in de kleuren van het hoesje. Vooraf bekijken kan met `?voorbeeld=hf1`, `hf2`, `hf3`, `finale` of `winnaar` achter het adres.

## Instagram

`.github/workflows/instagram.yml` plaatst iedere dag een post met drie beelden: het nieuws van de dag, de grootste stijgers in procenten en het aftellen. Dit stopt vanzelf na 30 januari 2027 en kost niets.

**Aanzetten:** zet de toegangssleutel van Instagram als secret `INSTAGRAM_TOKEN` onder **Settings -> Secrets and variables -> Actions**. Zonder sleutel wordt er niets geplaatst. Maak de sleutel op developers.facebook.com onder **API setup with Unified login** met **Generate token**, met het recht `instagram_content_publish`. Kies een geldigheid tot na 30 januari 2027.

**Beheren** doe je in `data/instagram.json`. Wijzigingen tot een kwartier voor de ingestelde tijd tellen dezelfde dag mee.
- `"pauze": true` stopt het plaatsen tijdelijk.
- `"tijd": "13:00"` is de tijd van plaatsen (Nederlandse tijd). Kies tussen 12:30 en 15:30; eerder zijn de cijfers van de dag nog niet binnen.
- `"hashtags": ["LVK2027", "vastelaovend"]` zet hashtags onder elke post. Leeg (`[]`) betekent geen hashtags.
- `"overslaan": ["2026-12-31"]` slaat dagen over.
- `"uitgelicht": {"2026-12-29": "pruuf-mar"}` kiest zelf de deelnemer; gebruik de `slug` uit `data/artists.json`.
- `"eigenBericht": {"2027-01-01": {"titel": "Gelukkig nieuwjaar!", "tekst": "Nog een week."}}` vervangt het eerste beeld door een eigen bericht.

**Weekschema:** maandag stijgers van de week, dinsdag, woensdag en vrije vrijdagen een uitgelichte deelnemer, donderdag voorbeschouwing, zaterdag top 10, zondag top 3 per halve finale. Op de avond van een halve finale of de finale staan alle deelnemers erop. De finalisten en de winnaar verschijnen zodra ze in `data/artists.json` staan.

**Voorbeeld bekijken of zelf plaatsen:** tabblad **Actions** -> **Dagelijkse Instagrampost** -> **Run workflow**. Zonder vinkje worden alleen voorbeelden gemaakt; die staan als download onderaan de run. Met het vinkje wordt de post van vandaag direct geplaatst en vervalt de automatische post van die dag.

De stijging telt alleen bij nummers met minstens 1.000 streams. In `data/instagram-status.json` staat wat er geplaatst is, zodat niets dubbel verschijnt.

De vaste afbeeldingen (profielfoto, hoogtepunten, welkomstpost, alle deelnemers) staan in de map `instagram`.
