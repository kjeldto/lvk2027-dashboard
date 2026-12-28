// Maakt de vaste Instagram-afbeeldingen (map instagram): profielfoto, hoogtepunten, welkomstpost en alle deelnemers.
// Eenmalig nodig, of na een wijziging van de stijl. Vereist Playwright.
// Gebruik: node scripts/build-instagram-profile.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const font = (w) => `@font-face{font-family:Inter;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(`assets/fonts/inter-latin-${w}-normal.woff2`).toString("base64")})}`;
const base = `${font(500)}${font(800)}*{box-sizing:border-box;margin:0}body{font:500 44px/1.35 Inter,sans-serif;color:#fff;overflow:hidden}svg{display:block}`;
const icon = fs.readFileSync("assets/icon.svg", "utf8");
// Instagram snijdt rond uit: rood en groen beginnen daarom verder naar binnen dan in het app-icoon.
const bright = "linear-gradient(135deg,#b91c1c 17%,#d99a06 50%,#15803d 83%)";
const bars = '<g fill="#fff"><rect x="13" y="36" width="10" height="15" rx="3"/><rect x="27" y="25" width="10" height="26" rx="3"/><rect x="41" y="13" width="10" height="38" rx="3"/></g>';

const line = (d) => `<svg viewBox="0 0 24 24" width="520" height="520" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const highlights = {
  steigers: line('<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>'),
  "top-10": line('<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H3.5c0 3 1.2 5 3.8 5M17 6h3.5c0 3-1.2 5-3.8 5M12 15v4M8 20h8"/>'),
  aftellen: line('<circle cx="12" cy="13" r="8"/><path d="M12 8.5V13l3 2M9.5 2h5M12 2v3"/>'),
  deelnemers: line('<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
  finale: line('<path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9z"/>'),
};

const jobs = [["profielfoto", 1080, 1080, `<style>${base}body{height:1080px;background:${bright}}</style>
  <svg viewBox="0 0 64 64" width="920" height="920" style="position:absolute;left:80px;top:80px">${bars}</svg>`]];
for (const [name, svg] of Object.entries(highlights)) jobs.push([`hoogtepunt-${name}`, 1080, 1920,
  `<style>${base}body{height:1920px;background:${bright};display:grid;place-items:center}</style>${svg}`]);
jobs.push(["welkomstpost", 1080, 1350, `<style>${base}
  body{height:1350px;padding:110px 100px;background:linear-gradient(135deg,#7f1d1d,#a16207 52%,#14532d);display:flex;flex-direction:column;justify-content:space-between}
  .brand{display:flex;align-items:center;gap:28px;font-weight:800;font-size:56px}.brand svg{width:104px;height:104px}
  h1{font-weight:800;font-size:104px;line-height:1.05;letter-spacing:-.02em}p{margin-top:36px}
  li{list-style:none;padding:26px 0;border-top:2px solid #ffffff40;font-weight:800}ul{padding:0}</style>
  <div class="brand">${icon}LVK Monitor</div>
  <div><h1>Wie steigt er naar de top?</h1><p>Iedere dag de streamcijfers van alle 60 halvefinalisten van het LVK 2027.</p></div>
  <ul><li>De grootste steigers</li><li>De actuele top 10</li><li>Aftellen naar de halve finales</li></ul>
  <div><b style="font-weight:800">lvkmonitor.nl</b><div style="font-size:32px;opacity:.9">Onafhankelijk, geen officieel LVK-account</div></div>`]);

const night = "linear-gradient(180deg,#0b1030 0%,#2a1458 42%,#7a1d4f 76%,#c2541b 100%)"; // als de releasekalender

// Vaste toevalsreeks, zodat de afbeeldingen bij iedere run gelijk blijven.
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const colors = ["#fde047", "#ffffff", "#f87171", "#4ade80", "#fb923c"];
function confetti(count, width, height, allowed, size) {
  let shapes = "";
  const placed = [];
  for (let i = 0; i < count;) {
    const x = random() * width, y = random() * height;
    if (!allowed(x, y) || placed.some(([px, py]) => Math.hypot(px - x, py - y) < size * 1.45)) continue;
    placed.push([x, y]);
    const s = size * (0.6 + random() * 0.8), fill = colors[i % colors.length], turn = `translate(${x} ${y}) rotate(${random() * 360})`;
    shapes += [`<rect x="${-s / 2}" y="${-s / 4}" width="${s}" height="${s / 2}" rx="${s / 10}" fill="${fill}" transform="${turn}"/>`,
      `<circle r="${s / 3.2}" fill="${fill}" transform="${turn}"/>`,
      `<path d="M${-s * .7} 0q${s * .35} ${-s * .7} ${s * .7} 0t${s * .7} 0" fill="none" stroke="${fill}" stroke-width="${s / 4.5}" stroke-linecap="round" transform="${turn}"/>`][i % 3];
    i++;
  }
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="position:absolute;inset:0">${shapes}</svg>`;
}
const rays = (x, y, strength, glow = "255 244 190/.55") => `<div style="position:absolute;inset:0;background:radial-gradient(circle at ${x} ${y},rgb(${glow}),transparent 42%),repeating-conic-gradient(from 7deg at ${x} ${y},rgb(255 255 255/${strength}) 0 10deg,transparent 10deg 20deg)"></div>`;

// Extra post: de hoesjes van alle 60 deelnemers als stijgende staven, op volgorde van artists.json (geen stand).
const artists = JSON.parse(fs.readFileSync("data/artists.json", "utf8"));
async function cover(a) {
  const url = a.thumbnail || `https://i.ytimg.com/vi/${a.youtubeVideoId}/hqdefault.jpg`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Hoesje van ${a.artist}: HTTP ${response.status}`);
  return `<div class="tile"><img ${a.thumbnail ? "" : 'class="wide"'} src="data:image/jpeg;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}"></div>`;
}
const covers = await Promise.all(artists.map(cover));
const heights = [3, 3, 4, 5, 5, 6, 7, 8, 9, 10];
if (heights.reduce((a, b) => a + b) !== covers.length) throw new Error("De staven passen niet bij het aantal deelnemers");
const columns = heights.map((n) => `<div class="column">${covers.splice(0, n).join("")}</div>`).join("");
jobs.push(["alle-deelnemers", 1080, 1350, `<style>${base}
  body{height:1350px;background:${night}}
  .chart{position:absolute;left:40px;right:40px;bottom:40px;display:flex;align-items:flex-end;gap:8px}
  .column{flex:1;display:grid;gap:8px}.tile{aspect-ratio:1;border-radius:14px;overflow:hidden;box-shadow:0 6px 16px #0007}
  .tile img{width:100%;height:100%;object-fit:cover;display:block}.wide{transform:scale(1.34)}
  .text{position:absolute;left:60px;top:64px}.brand{display:flex;align-items:center;gap:22px;font-weight:800;font-size:46px}.brand svg{width:84px;height:84px}
  h1{margin-top:52px;font-weight:800;font-size:112px;line-height:1;letter-spacing:-.03em}h1 em{font-style:normal;color:#fde047}
  p{margin-top:32px;width:450px;font-size:36px}p b{font-weight:800}</style>
  ${rays("85%", "10%", .05, "236 72 60/.6")}${confetti(46, 1080, 1350, (x, y) => ((y < 230 && x > 500) || (x > 640 && y < 420)) && !(x > 800 && y > 270), 32)}
  <div class="chart">${columns}</div>
  <div class="text"><div class="brand">${icon}LVK Monitor</div><h1>Wie<br>steigt<br>naar de<br><em>top?</em></h1>
  <p>60 nummers, iedere dag de nieuwste streamstand.</p></div>`]);

fs.mkdirSync("instagram", { recursive: true });
const browser = await chromium.launch();
for (const [name, width, height, html] of jobs) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<!DOCTYPE html><meta charset="utf-8">${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `instagram/${name}.jpg`, type: "jpeg", quality: 95 });
  await page.close();
}
await browser.close();
