# 51e LVK (2027) Dashboard

Deze zip bevat de complete bestandenstructuur om direct op GitHub Pages te zetten:

1. `index.html` – Het interactieve dashboard (Tussenstand, Deelnemers, Verloop, Bronnen & Koppelingen, Regio & Statistieken).
2. `data/artists.json` – Alle 60 halvefinalisten inclusief vervanger #52 (*Timo & Dave – Vief menute*, Nieuwstadt).
3. `data/snapshots.json` – Start leeg (`[]`) en wordt dagelijks aangevuld met YouTube- en Spotify-cijfers.
4. `.github/workflows/fetch-stats.yml` – Automatische dagelijkse GitHub Action (10:17 UTC, 11:17 in de Nederlandse winter).
5. `scripts/fetch-youtube.mjs` – Haalt YouTube-views op via de officiële YouTube Data API v3.
6. `scripts/fetch-spotify.mjs` – Haalt Spotify-streams op via de API van MyStreamCount op RapidAPI.
7. `data/spotify-status.json` – Houdt bij welk nummer wanneer is opgehaald en hoeveel gratis tegoed er over is.

## Installatie op GitHub (zonder code)
1. Maak een **Public** repository aan op github.com.
2. Upload alle bestanden uit deze zip (met behoud van de mappen `data/`, `scripts/` en `.github/workflows/`).
3. Voeg onder **Settings -> Secrets and variables -> Actions** de secrets `YOUTUBE_API_KEY` en `RAPIDAPI_KEY` toe.
4. Zet onder **Settings -> Actions -> General -> Workflow permissions** de rechten op **Read and write permissions**.
5. Zet onder **Settings -> Pages** de bron op `main` / `/ (root)`.

## Spotify-cijfers
- Het gratis abonnement geeft 50 opvragingen per maand. Het script verdeelt die over de maand (ongeveer 2 nummers per dag) en laat er altijd 2 over.
- Nummers zonder cijfer gaan voor, daarna de oudste meting. Zodra precies 20 nummers in `data/artists.json` `"finalist": true` hebben, gaan die 20 voor.
- Bij elke opvraging worden ook de eerdere dagen aangevuld die MyStreamCount kent.
- Staat er meer tegoed op je account, dan haalt het script vanzelf meer nummers per dag op.
- **Zelf een run starten:** tabblad **Actions** -> **Dagelijkse streamcijfers** -> **Run workflow**. Een tweede run op dezelfde dag verbruikt geen extra tegoed als het deel van die dag al op is.

## YouTube-cijfers
Alle nummers met een video worden iedere dag opgehaald. Vul bij `youtubeVideoId` het video-ID in; een hele YouTube-link werkt ook. Gebruik `-` als er geen video is.

## Finalisten invullen
Zet in `data/artists.json` bij de 20 finalisten `"finalist": false` om naar `"finalist": true`. Zodra er precies 20 zijn ingevuld, toont de tussenstand standaard alleen de finalisten. De stand van alle 60 blijft te kiezen.
