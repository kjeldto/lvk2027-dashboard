# 51e LVK (2027) Dashboard

Deze zip bevat de complete bestandenstructuur om direct op GitHub Pages te zetten:

1. `index.html` – Het interactieve dashboard (Overzicht, Streams Tracker, Bronnen & Koppelingen, Regio & Statistieken).
2. `data/artists.json` – Alle 60 halvefinalisten inclusief vervanger #52 (*Timo & Dave – Vief menute*, Nieuwstadt).
3. `data/snapshots.json` – Start leeg (`[]`) en wordt dagelijks aangevuld met YouTube-cijfers (en via CSV-import met Spotify/MyStreamCount).
4. `.github/workflows/fetch-stats.yml` – Automatische dagelijkse GitHub Action (06:00 UTC).
5. `scripts/fetch-youtube.mjs` – Haalt YouTube-views op via de officiële YouTube Data API v3.

## Installatie op GitHub (zonder code)
1. Maak een **Public** repository aan op github.com.
2. Upload alle bestanden uit deze zip (met behoud van de mappen `data/`, `scripts/` en `.github/workflows/`).
3. Voeg onder **Settings -> Secrets and variables -> Actions** een secret toe genaamd `YOUTUBE_API_KEY`.
4. Zet onder **Settings -> Actions -> General -> Workflow permissions** de rechten op **Read and write permissions**.
5. Zet onder **Settings -> Pages** de bron op `main` / `/ (root)`.
