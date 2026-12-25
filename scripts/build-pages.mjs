// Maakt per deelnemer een eigen pagina (deelnemer/<slug>/index.html) en de voorbeeldkaarten
// die WhatsApp en Facebook tonen (assets/share). Elke pagina is een kopie van index.html met
// eigen titel, omschrijving en afbeelding; de cijfers op de pagina zelf worden live geladen.
// Gebruik: node scripts/build-pages.mjs [--no-cards]
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SITE = "https://www.lvkmonitor.nl/";
const SHARE = "assets/share";
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const escape = (text) => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 8);
const count = (n) => n.toLocaleString("nl-NL");

const artists = readJson("data/artists.json");
const snapshots = readJson("data/snapshots.json");

// Zelfde totaal als op de website: laatste YouTube-stand plus laatste Spotify-stand.
const lastOf = (artist, source) => snapshots
  .filter((s) => s.number === artist.number && Number.isFinite(s[source]))
  .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
for (const artist of artists) {
  if (!/^[a-z0-9-]+$/.test(artist.slug ?? "")) throw new Error(`Nummer ${artist.number} heeft geen geldige slug in artists.json`);
  const last = ["youtube", "spotify"].map((source) => [source, lastOf(artist, source)]).filter(([, s]) => s);
  artist.total = last.length ? last.reduce((sum, [source, s]) => sum + s[source], 0) : null;
}
if (new Set(artists.map((a) => a.slug)).size !== artists.length) throw new Error("Dubbele slug in artists.json");
const position = (artist) => artist.total === null ? null : 1 + artists.filter((a) => a.total > artist.total).length;
const lastDate = snapshots.map((s) => s.date).sort().at(-1);
const day = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(lastDate));
const imageUrl = (a) => a.thumbnail || (a.youtubeVideoId !== "-" ? `https://i.ytimg.com/vi/${a.youtubeVideoId}/hqdefault.jpg` : null);

// ---- Voorbeeldkaarten ----
const font = (weight) => `@font-face{font-family:Inter;font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(`assets/fonts/inter-latin-${weight}-normal.woff2`).toString("base64")})}`;
const STYLE = `${font(500)}${font(800)}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;overflow:hidden;font:500 32px/1.25 Inter,sans-serif;color:#fff}
.card{width:1200px;height:630px;padding:60px;background:linear-gradient(115deg,#7f1d1d,#a16207 52%,#14532d)}
.brand{display:flex;align-items:center;gap:20px;font-weight:800;font-size:40px}.brand svg{width:64px;height:64px}
img,.none{object-fit:cover;background:#0005;flex:none}b{font-weight:800}`;
const icon = fs.readFileSync("assets/icon.svg", "utf8");

async function cover(artist) {
  const url = imageUrl(artist);
  if (!url) return '<div class="none"></div>';
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Hoesje van ${artist.artist}: HTTP ${response.status}`);
  return `<img src="data:image/jpeg;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}">`;
}

const chrome = ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => fs.existsSync(file));
function render(html, file, width = 1200, height = 630) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "kaart-"));
  const page = path.join(folder, "kaart.html");
  fs.writeFileSync(page, `<!DOCTYPE html><meta charset="utf-8">${html}`);
  execFileSync(chrome, ["--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${folder}/profiel`,
    `--window-size=${width},${height}`, `--screenshot=${path.resolve(file)}`, `file://${page}`], { stdio: "ignore", timeout: 60000 });
  fs.rmSync(folder, { recursive: true, force: true });
}

const cardsFile = `${SHARE}/cards.json`;
const cards = fs.existsSync(cardsFile) ? readJson(cardsFile) : {};
// Alleen kaarten maken die nieuw of veranderd zijn. Een mislukte kaart houdt de rest niet tegen.
async function card(name, input, html, width, height) {
  const version = hash(input);
  if (cards[name] === version && fs.existsSync(`${SHARE}/${name}.jpg`)) return;
  try {
    render(await html(), `${SHARE}/${name}.jpg`, width, height);
    cards[name] = version;
  } catch (error) {
    console.log(`::warning::Voorbeeldkaart ${name} niet gemaakt: ${error.message.split("\n")[0]}`);
  }
}

if (!process.argv.includes("--no-cards")) {
  if (!chrome) throw new Error("Geen Chrome gevonden voor de voorbeeldkaarten");
  fs.mkdirSync(SHARE, { recursive: true });
  for (const size of [180, 192, 512]) {
    if (!fs.existsSync(`assets/icon-${size}.png`)) {
      render(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon.replace(' rx="14"', "")}`, `assets/icon-${size}.png`, size, size);
    }
  }
  const top = artists.filter((a) => a.total !== null).sort((a, b) => b.total - a.total).slice(0, 3);
  await card("home", JSON.stringify([STYLE, day, top.map((a) => [a.artist, a.title, a.total])]), async () => `<style>${STYLE}
    .row{display:flex;align-items:center;gap:26px;margin-top:22px}.row img,.row .none{width:104px;height:104px;border-radius:14px}
    .row i{font-style:normal;font-weight:800;font-size:44px;width:34px}.row div.t{flex:1;min-width:0}.row div.t *{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .row b{font-size:38px}.row span{font-size:28px;opacity:.85}.row strong{font-weight:800;font-size:40px}</style>
    <div class="card"><div class="brand">${icon}LVK Monitor</div><div style="margin-top:20px;font-size:32px">Meest gestreamd voor het LVK 2027 · stand op ${day}</div>
    ${(await Promise.all(top.map(async (a, i) => `<div class="row"><i>${i + 1}</i>${await cover(a)}<div class="t"><b>${escape(a.artist)}</b><span>${escape(a.title)}</span></div><strong>${count(a.total)}</strong></div>`))).join("")}</div>`);
  // Alle hoesjes in één afbeelding voor de releasekalender: 10 naast elkaar, op volgorde van artists.json.
  await card("covers", JSON.stringify([120, artists.map(imageUrl)]), async () => `<style>body{width:1200px;height:${Math.ceil(artists.length / 10) * 120}px;display:grid;grid-template-columns:repeat(10,120px);grid-auto-rows:120px;background:#475569}
    *{margin:0}div{overflow:hidden}img{width:100%;height:100%;object-fit:cover;display:block}img.wide{transform:scale(1.34)}</style>
    ${(await Promise.all(artists.map(async (a) => `<div>${(await cover(a)).replace("<img ", a.thumbnail ? "<img " : '<img class="wide" ')}</div>`))).join("")}`, 1200, Math.ceil(artists.length / 10) * 120);
  for (const a of artists) {
    await card(a.slug, JSON.stringify([STYLE, a.artist, a.title, a.city, a.semiFinal, imageUrl(a)]), async () => `<style>${STYLE}
      .card{display:flex;gap:56px;align-items:center}.card>img,.card>.none{width:510px;height:510px;border-radius:28px;box-shadow:0 12px 40px #0006}
      .text{flex:1;min-width:0;height:510px;display:flex;flex-direction:column;justify-content:space-between}h1{font-weight:800;font-size:${Math.max(...a.artist.split(' ').map((word) => word.length)) > 13 || a.artist.length > 18 ? 50 : 62}px;line-height:1.08;overflow-wrap:break-word}</style>
      <div class="card">${await cover(a)}<div class="text"><div class="brand">${icon}LVK Monitor</div>
      <div><h1>${escape(a.artist)}</h1><div style="margin-top:16px;font-size:36px">${escape(a.title)}</div><div style="margin-top:12px;font-size:28px;opacity:.85">${escape(a.city)} · Halve finale ${a.semiFinal}</div></div>
      <div style="font-size:30px"><b>Bekijk de actuele stand</b><br>lvkmonitor.nl</div></div></div>`);
  }
  fs.writeFileSync(cardsFile, `${JSON.stringify(cards, null, 2)}\n`);
}

// ---- Pagina's ----
const START = "  <!-- deel:start -->\n";
const END = "  <!-- deel:einde -->\n";
function meta({ title, description, url, name }) {
  const image = `${SITE}${SHARE}/${name}.jpg?v=${cards[name] ?? "1"}`;
  return `${START}  <title>${escape(title)}</title>
  <meta name="description" content="${escape(description)}" />
  <link rel="canonical" href="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="LVK Monitor" />
  <meta property="og:locale" content="nl_NL" />
  <meta property="og:title" content="${escape(name === "home" ? "LVK Monitor 2027" : title)}" />
  <meta property="og:description" content="${escape(description)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
${END}`;
}
const source = fs.readFileSync("index.html", "utf8").replace(/data-covers="[^"]*"/, `data-covers="${cards.covers ?? "0"}"`);
const from = source.indexOf(START);
const to = source.indexOf(END);
if (from < 0 || to < from) throw new Error("Markeringen voor deel-informatie ontbreken in index.html");
const withMeta = (info) => source.slice(0, from) + meta(info) + source.slice(to + END.length);

const home = withMeta({
  title: "51ste LVK Monitor 2027", name: "home", url: SITE,
  description: "Dagelijkse tussenstand van de streams op YouTube en Spotify van alle deelnemers aan het 51e LVK."
});
for (const a of artists) {
  const place = position(a);
  const html = withMeta({
    title: `${a.artist} – ${a.title} | LVK Monitor`, name: a.slug, url: `${SITE}deelnemer/${a.slug}/`,
    description: place ? `Positie ${place} van ${artists.length} met ${count(a.total)} streams op ${day}. Bekijk de actuele stand en het verloop.` : "Bekijk de actuele stand en het verloop."
  }).replace('<html lang="nl">', `<html lang="nl" data-artist="${a.number}">`).replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n  <base href="../../" />');
  fs.mkdirSync(`deelnemer/${a.slug}`, { recursive: true });
  fs.writeFileSync(`deelnemer/${a.slug}/index.html`, html);
}
fs.writeFileSync("index.html", home);
// Lijst van alle pagina's voor zoekmachines.
const urls = [SITE, ...artists.map((a) => `${SITE}deelnemer/${a.slug}/`)];
fs.writeFileSync("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${url}</loc><lastmod>${lastDate}</lastmod></url>`).join("\n")}
</urlset>
`);
console.log(`${artists.length} deelnemerspagina's bijgewerkt.`);
