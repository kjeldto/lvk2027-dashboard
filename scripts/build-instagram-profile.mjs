// Maakt de vaste Instagram-afbeeldingen (map instagram): profielfoto, hoogtepunten en welkomstpost.
// Eenmalig nodig, of na een wijziging van de stijl. Vereist Playwright.
// Gebruik: node scripts/build-instagram-profile.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const font = (w) => `@font-face{font-family:Inter;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(`assets/fonts/inter-latin-${w}-normal.woff2`).toString("base64")})}`;
const base = `${font(500)}${font(800)}*{box-sizing:border-box;margin:0}body{font:500 44px/1.35 Inter,sans-serif;color:#fff;overflow:hidden}svg{display:block}`;
const icon = fs.readFileSync("assets/icon.svg", "utf8");
// Instagram snijdt rond uit: rood en groen beginnen daarom verder naar binnen dan in het app-icoon.
const bright = "linear-gradient(135deg,#c81e1e 15%,#e8a90c 50%,#15803d 85%)";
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
// Confetti in een ring: niet achter het symbool en niet buiten de ronde uitsnede.
const ring = (cy, from, to) => (x, y) => { const d = Math.hypot(x - 540, y - cy); return d > from && d < to; };
const gold = '<defs><linearGradient id="goud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#fff1b8"/></linearGradient></defs>';
const shadow = "filter:drop-shadow(0 18px 22px rgb(60 20 0/.45))";
const bars = `${gold}<g fill="url(#goud)"><rect x="13" y="36" width="10" height="15" rx="3"/><rect x="27" y="25" width="10" height="26" rx="3"/><rect x="41" y="13" width="10" height="38" rx="3"/></g>`;

const symbol = (d) => `<svg viewBox="0 0 24 24" width="430" height="430" style="position:relative;${shadow}" fill="#fff" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const highlights = {
  steigers: symbol('<path fill="none" stroke-width="3" d="M3 18l6-6 4 4 8-10M14.5 5.5H21V12"/>'),
  "top-10": symbol('<path d="M7 3.5h10V10a5 5 0 0 1-10 0z"/><path fill="none" d="M7 6H3.5c0 3 1.2 5 3.8 5M17 6h3.5c0 3-1.2 5-3.8 5M12 15v4M8 20h8"/>'),
  aftellen: symbol('<circle cx="12" cy="13.5" r="8"/><path fill="none" d="M9.5 2h5M12 2v3"/><path fill="none" stroke="#b45309" d="M12 9v4.5l3 2"/>'),
  deelnemers: symbol('<rect x="9" y="2.5" width="6" height="11" rx="3"/><path fill="none" d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
  finale: symbol('<path d="M12 2.8l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.3l-5.7 3 1.1-6.3L2.8 9.5l6.4-.9z"/>'),
};

const jobs = [["profielfoto", 1080, 1080, `<style>${base}body{height:1080px;background:${bright}}</style>${rays("50%", "50%", .13)}
  ${confetti(34, 1080, 1080, (x, y) => ring(540, 385, 500)(x, y), 44)}
  <svg viewBox="0 0 64 64" width="860" height="860" style="position:absolute;left:110px;top:110px;${shadow}">${bars}</svg>`]];
for (const [name, svg] of Object.entries(highlights)) jobs.push([`hoogtepunt-${name}`, 1080, 1920,
  `<style>${base}body{height:1920px;background:${bright};display:grid;place-items:center}</style>${rays("50%", "50%", .13)}${confetti(26, 1080, 1920, ring(960, 350, 490), 46)}${svg}`]);

// Welkomstpost: de hoesjes van alle 60 deelnemers als stijgende staven, op volgorde van artists.json (geen stand).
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
jobs.push(["welkomstpost", 1080, 1350, `<style>${base}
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
