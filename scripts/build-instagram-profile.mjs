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
