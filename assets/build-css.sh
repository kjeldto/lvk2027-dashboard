#!/usr/bin/env bash
# Maakt assets/style.css opnieuw aan. Nodig na het toevoegen van nieuwe opmaakklassen in index.html.
set -euo pipefail
cd "$(dirname "$0")/.."
npx --yes tailwindcss@3 -i assets/tailwind.input.css -o assets/style.css --content index.html --minify
# Nieuw versienummer, zodat browsers niet de oude opmaak blijven gebruiken.
version=$(sha256sum assets/style.css | cut -c1-8)
sed -i "s/style\\.css?v=[0-9a-f]*/style.css?v=$version/" index.html
