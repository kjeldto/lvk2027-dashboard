#!/usr/bin/env bash
# Maakt assets/style.css opnieuw aan. Nodig na het toevoegen van opmaakklassen of het wijzigen van assets/app.js.
set -euo pipefail
cd "$(dirname "$0")/.."
npx --yes --package tailwindcss@3 tailwindcss -c assets/tailwind.config.js -i assets/tailwind.input.css -o assets/style.css --minify
# Nieuw versienummer, zodat browsers niet de oude opmaak blijven gebruiken.
version=$(sha256sum assets/style.css | cut -c1-8)
sed -i "s/style\\.css?v=[0-9a-f]*/style.css?v=$version/" index.html
version=$(sha256sum assets/app.js | cut -c1-8)
sed -i "s/app\\.js?v=[0-9a-f]*/app.js?v=$version/" index.html
# De deelnemerspagina's zijn kopieën van index.html.
node scripts/build-pages.mjs --no-cards
