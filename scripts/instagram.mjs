// Dagelijkse Instagrampost: maakt de beelden en de tekst, en plaatst ze.
// Gebruik: node scripts/instagram.mjs maken [--datum 2027-01-08]   beelden en post.json in instagram/dagelijks/<datum>
//          node scripts/instagram.mjs wachten [minuten]            wacht tot de ingestelde tijd (min. minuten ervoor)
//          node scripts/instagram.mjs plaatsen                     plaatst de post van vandaag (INSTAGRAM_TOKEN nodig)
//          node scripts/instagram.mjs testen                       controleert de koppeling, plaatst niets
// Instellingen: data/instagram.json. Wat er geplaatst is: data/instagram-status.json.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SITE = "https://www.lvkmonitor.nl/";
const FOLDER = "instagram/dagelijks";
const STATUS = "data/instagram-status.json";
const LAST_DAY = "2027-01-30"; // gelijk aan LAST_DAY in .github/workflows/fetch-stats.yml
const MIN_STREAMS = 1000; // minder streams: een paar luisteraars geven dan al een groot percentage
const EVENTS = [ // gelijk aan EVENTS in assets/app.js
  { name: "Halve finale 1", semi: 1, date: "2027-01-08", time: "18.00" },
  { name: "Halve finale 2", semi: 2, date: "2027-01-15", time: "18.00" },
  { name: "Halve finale 3", semi: 3, date: "2027-01-22", time: "18.00" },
  { name: "Finale", semi: null, date: "2027-01-29", time: "20.00" }
];

const [command, ...args] = process.argv.slice(2);
const option = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const readJson = (file, fallback) => {
  if (!fs.existsSync(file) && fallback !== undefined) return fallback;
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (error) { throw new Error(`${file} is niet leesbaar: ${error.message}`); }
};
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const escape = (text) => String(text).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
const date = option("--datum") ?? today();
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Ongeldige datum: ${date}`);
const shiftDay = (d, days) => new Date(Date.parse(d) + days * 864e5).toISOString().slice(0, 10);
const daysUntil = (d) => Math.round((Date.parse(d) - Date.parse(date)) / 864e5);
const dayName = (d, options = { day: "numeric", month: "long" }) => new Intl.DateTimeFormat("nl-NL", { ...options, timeZone: "UTC" }).format(new Date(d));
const count = (n) => n.toLocaleString("nl-NL");
const percent = (n) => `+${n.toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const config = readJson("data/instagram.json");
if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(config.tijd ?? "")) throw new Error('"tijd" in data/instagram.json moet er zo uitzien: "13:00"');
const status = readJson(STATUS, { geplaatst: {} });

// ---- Cijfers ----
const artists = readJson("data/artists.json");
const snapshots = readJson("data/snapshots.json").filter((s) => s.date <= date);
const SOURCES = ["youtube", "spotify"];
const days = [...new Set(snapshots.map((s) => s.date))].sort();
const lastDate = days.at(-1);
const dayCount = (d) => snapshots.filter((s) => s.date === d).length;
const fullDays = days.filter((d) => dayCount(d) >= artists.length * 0.8); // de eerste dagen waren nog niet compleet
const at = (a, d) => snapshots.find((s) => s.number === a.number && s.date === d);

for (const a of artists) {
  a.sources = SOURCES.filter((source) => snapshots.some((s) => s.number === a.number && Number.isFinite(s[source])));
  // Zelfde totaal als op de website: laatste stand van YouTube plus laatste stand van Spotify.
  const last = a.sources.map((source) => snapshots.filter((s) => s.number === a.number && Number.isFinite(s[source])).sort((x, y) => x.date.localeCompare(y.date)).at(-1)[source]);
  a.total = last.length ? last.reduce((x, y) => x + y, 0) : null;
}
const ranked = (list) => list.filter((a) => a.total !== null).sort((a, b) => b.total - a.total);
const place = (a) => a.total === null ? null : 1 + artists.filter((b) => b.total > a.total).length;

// Stijging in procenten. Alleen als dezelfde bronnen op beide dagen bekend zijn, anders telt een nieuwe bron als stijging.
function growth(a, from) {
  const before = at(a, from), after = at(a, lastDate);
  if (!before || !after || !a.sources.length || !a.sources.every((s) => Number.isFinite(before[s]) && Number.isFinite(after[s]))) return null;
  const old = a.sources.reduce((sum, s) => sum + before[s], 0);
  const extra = a.sources.reduce((sum, s) => sum + after[s] - before[s], 0);
  return old > 0 ? { artist: a, old, extra, percent: extra / old * 100 } : null;
}
const risers = (from) => from ? artists.map((a) => growth(a, from)).filter((g) => g && g.old >= MIN_STREAMS && g.extra > 0).sort((a, b) => b.percent - a.percent).slice(0, 5) : [];

const fresh = lastDate === date && fullDays.at(-1) === date;
const previous = fullDays.filter((d) => d < lastDate).at(-1);
const weekAgo = fullDays.filter((d) => d <= shiftDay(lastDate, -7)).at(-1) ?? fullDays.find((d) => d < lastDate);

// ---- Beelden ----
const font = (weight) => `@font-face{font-family:Inter;font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(`assets/fonts/inter-latin-${weight}-normal.woff2`).toString("base64")})}`;
const icon = fs.readFileSync("assets/icon.svg", "utf8");
const STYLE = `${font(500)}${font(800)}
*{box-sizing:border-box;margin:0}body{width:1080px;height:1350px;overflow:hidden;font:500 36px/1.3 Inter,sans-serif;color:#fff}b,h1{font-weight:800}
.slide{width:1080px;height:1350px;padding:84px 90px;display:flex;flex-direction:column;background:linear-gradient(135deg,#7f1d1d,#a16207 52%,#14532d)}
.brand{display:flex;align-items:center;gap:22px;font-weight:800;font-size:42px}.brand svg{width:76px;height:76px}.brand span{margin-left:auto;font-weight:500;font-size:30px}
h1{margin-top:50px;font-size:84px;line-height:1.04;letter-spacing:-.025em}.sub{margin-top:18px;font-size:34px}
.main{flex:1;min-height:0;padding:20px 0 26px;display:flex;flex-direction:column;justify-content:center}.foot{display:flex;justify-content:space-between;font-size:30px}
img,.none{object-fit:cover;background:#0005;flex:none;display:block}
.row{display:flex;align-items:center;gap:28px;padding:15px 0}.row+.row{border-top:2px solid #ffffff38}
.row i{font-style:normal;font-weight:800;text-align:center;flex:none;border-radius:50%}.t{flex:1;min-width:0}.t *{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.v{text-align:right;font-weight:800;white-space:nowrap}.v small{display:block;font-weight:500;font-size:26px}
.m1{background:linear-gradient(145deg,#fef08a,#eab308 55%,#ca8a04);color:#1c1402}.m2{background:linear-gradient(145deg,#f8fafc,#cbd5e1 55%,#94a3b8);color:#0f172a}.m3{background:linear-gradient(145deg,#fed7aa,#f59e42 60%,#d97706);color:#1c0d02}`;

const covers = new Map();
async function cover(a) {
  if (!covers.has(a.number)) {
    const url = a.thumbnail || (a.youtubeVideoId && a.youtubeVideoId !== "-" ? `https://i.ytimg.com/vi/${a.youtubeVideoId}/hqdefault.jpg` : null);
    let html = '<div class="none"></div>';
    try {
      if (url) {
        const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        html = `<img src="data:image/jpeg;base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}">`;
      }
    } catch (error) {
      console.log(`::warning::Hoesje van ${a.artist} ontbreekt: ${error.message}`);
    }
    covers.set(a.number, html);
  }
  return covers.get(a.number);
}

const slide = (title, sub, main, foot = "") => `<div class="slide"><div class="brand">${icon}LVK Monitor<span>${dayName(date)}</span></div>
  <h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}<div class="main">${main}</div><div class="foot"><b>lvkmonitor.nl</b><span>${foot}</span></div></div>`;

// Ranglijst: rows = [{ artist, value, small }]
async function list(rows) {
  const big = rows.length <= 5, size = big ? 124 : 64;
  const html = await Promise.all(rows.map(async ({ artist: a, value, small }, i) => `<div class="row">
    <i class="m${i + 1}">${i + 1}</i>${await cover(a)}<div class="t"><b>${escape(a.artist)}</b><span>${escape(a.title)}</span></div>
    <div class="v">${value}${small && big ? `<small>${small}</small>` : ""}</div></div>`));
  return `<style>.row{padding:${big ? 15 : 7}px 0}.row img,.row .none{width:${size}px;height:${size}px;border-radius:${big ? 18 : 10}px}
    .row i{width:${big ? 62 : 50}px;line-height:${big ? 62 : 50}px;font-size:${big ? 34 : 27}px}.t b{font-size:${big ? 38 : 29}px}.t span{font-size:${big ? 30 : 23}px;opacity:.9}.v{font-size:${big ? 44 : 32}px}</style>${html.join("")}`;
}
async function grid(group) {
  const html = await Promise.all(group.map(async (a) => `<div>${await cover(a)}<span>${escape(a.artist)}</span></div>`));
  return `<style>.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:12px 26px}.grid div{min-width:0}.grid img,.grid .none{width:100%;height:auto;aspect-ratio:1;border-radius:16px}
    .grid>div>span{display:block;margin-top:6px;font-size:20px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}</style><div class="grid">${html.join("")}</div>`;
}

const totals = (group) => group.map((a) => ({ artist: a, value: count(a.total) }));
const names = (group) => group.map((a) => a.artist).join(", ");
const lines = (group, value) => group.map((a, i) => `${i + 1}. ${a.artist} – ${a.title} (${value(a, i)})`).join("\n");

async function riserSlide(title, from, rows) {
  return {
    html: slide(title, `Stijging in streams sinds ${dayName(from)}, in procenten`,
      await list(rows.map((g) => ({ artist: g.artist, value: percent(g.percent), small: `+${count(g.extra)} streams` }))), `Vanaf ${count(MIN_STREAMS)} streams`),
    text: lines(rows.map((g) => g.artist), (a, i) => percent(rows[i].percent))
  };
}

function countdownSlide() {
  const next = EVENTS.find((e) => e.date >= date);
  if (!next) return null;
  const left = daysUntil(next.date);
  const rows = EVENTS.map((e) => {
    const d = daysUntil(e.date);
    return `<div class="row" ${d < 0 ? 'style="opacity:.6"' : ""}><div class="t"><b>${e.name}</b><span>${dayName(e.date, { weekday: "long", day: "numeric", month: "long" })} · ${e.time} uur</span></div>
      <div class="v">${d < 0 ? "Geweest" : d === 0 ? "Vandaag" : `${d} ${d === 1 ? "dag" : "dagen"}`}</div></div>`;
  }).join("");
  const big = left === 0 ? "Vanavond!" : left === 1 ? "Morgen!" : `${left}<small>dagen</small>`;
  const name = next.semi ? next.name.toLowerCase() : "de finale";
  return {
    html: slide(left < 2 ? "Het is bijna zover" : `Aftellen naar ${name}`, "",
      `<style>.big{font-weight:800;font-size:${left < 2 ? 160 : 270}px;line-height:1;letter-spacing:-.04em;margin-bottom:28px;white-space:nowrap}.big small{font-size:84px;letter-spacing:-.02em;margin-left:26px}
       .row{padding:12px 0}.t b{font-size:38px}.t span{font-size:29px;opacity:.9}.v{font-size:38px}</style><div class="big">${big}</div>${rows}`),
    text: left === 0 ? `Vanavond om ${next.time} uur: ${name}!` : left === 1 ? `Morgen om ${next.time} uur: ${name}!` : `Nog ${left} dagen tot ${name}.`
  };
}

async function spotlight() {
  const wanted = config.uitgelicht?.[date];
  let a = artists.find((x) => x.slug === wanted);
  if (wanted && !a) console.log(`::warning::Uitgelichte deelnemer "${wanted}" bestaat niet; er is een andere gekozen.`);
  if (!a) {
    // Loting met de datum als startpunt, uit de eerstvolgende halve finale en zonder herhaling.
    const semi = EVENTS.find((e) => e.date >= date)?.semi;
    const done = new Set(Object.values(status.geplaatst).map((p) => p.uitgelicht));
    const pool = artists.filter((x) => !done.has(x.slug) && (semi ? x.semiFinal === semi : x.finalist || !artists.some((y) => y.finalist)));
    const draw = (x) => crypto.createHash("sha256").update(date + x.slug).digest("hex");
    a = (pool.length ? pool : artists).toSorted((x, y) => draw(x).localeCompare(draw(y)))[0];
  }
  const rise = previous && growth(a, previous);
  const facts = [[a.total === null ? "–" : count(a.total), "streams"], [place(a) ? `${place(a)}e` : "–", `van ${artists.length}`], ...(rise && rise.extra >= 0 ? [[percent(rise.percent), `sinds ${dayName(previous)}`]] : [])];
  return {
    uitgelicht: a.slug,
    html: slide("Uitgelicht", "", `<style>.who{display:flex;flex-direction:column;align-items:center;text-align:center}.who img,.who .none{width:490px;height:490px;border-radius:32px;box-shadow:0 14px 44px #0007}
      .who h2{margin-top:32px;font-weight:800;font-size:${a.artist.length > 22 ? 48 : 62}px;line-height:1.1}.who p{margin-top:8px;font-size:38px}.facts{display:flex;margin-top:32px;width:100%}.facts div{flex:1}.facts b{display:block;font-size:48px}.facts span{font-size:28px}</style>
      <div class="who">${await cover(a)}<h2>${escape(a.artist)}</h2><p>${escape(a.title)}</p><p style="font-size:30px">${escape(a.city)} · Halve finale ${a.semiFinal}</p></div>
      <div class="facts" style="text-align:center">${facts.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>`),
    text: `Vandaag uitgelicht: ${a.artist} uit ${a.city} met "${a.title}". Ze komen uit in halve finale ${a.semiFinal}.${a.total === null ? "" : ` De teller staat op ${count(a.total)} streams, goed voor plek ${place(a)} van ${artists.length}.`}`
  };
}

const finalists = artists.filter((a) => a.finalist === true);
const winner = artists.find((a) => a.winner === true);

async function top(title, sub, group, size, intro) {
  const rows = ranked(group).slice(0, size);
  return { html: slide(title, sub, await list(totals(rows))), text: `${intro}\n\n${lines(rows, (a) => `${count(a.total)} streams`)}` };
}

// Het nieuws van de dag: eerst eigen berichten en vaste momenten, anders het weekschema.
async function news() {
  const own = config.eigenBericht?.[date];
  if (own) {
    if (!own.titel || !own.tekst) throw new Error(`eigenBericht van ${date} heeft een "titel" en een "tekst" nodig`);
    return { html: slide(escape(own.titel), "", `<div style="font-size:${own.tekst.length > 220 ? 42 : 54}px;line-height:1.35;white-space:pre-line">${escape(own.tekst)}</div>`), text: `${own.titel}\n\n${own.tekst}` };
  }
  const event = EVENTS.find((e) => e.date === date);
  if (event?.semi) {
    const group = artists.filter((a) => a.semiFinal === event.semi);
    return { html: slide("Vanavond", `${event.name} · ${event.time} uur · ${group.length} deelnemers`, await grid(group)), text: `Vanavond om ${event.time} uur is ${event.name.toLowerCase()}! Dit zijn de deelnemers: ${names(group)}.\n\nVoor wie duim jij?` };
  }
  if (event && finalists.length) return { html: slide("Vanavond", `De finale · ${event.time} uur · ${finalists.length} finalisten`, await grid(finalists)), text: `Vanavond om ${event.time} uur is de finale van het 51e LVK! Dit zijn de finalisten: ${names(finalists)}.\n\nWie wint er volgens jou?` };
  if (date === LAST_DAY) {
    if (winner) return { html: slide("De winnaar!", "51e LVK 2027", `<style>.who{text-align:center}.who img,.who .none{width:640px;height:640px;border-radius:36px;margin:0 auto;box-shadow:0 14px 44px #0007}.who h2{margin-top:36px;font-weight:800;font-size:68px;line-height:1.1}</style><div class="who">${await cover(winner)}<h2>${escape(winner.artist)}</h2><p>${escape(winner.title)}</p></div>`), text: `${winner.artist} wint het 51e LVK met "${winner.title}". Proficiat! 🏆` };
    return null;
  }
  if (finalists.length === 20 && !Object.values(status.geplaatst).some((p) => p.finalisten)) return { finalisten: true, html: slide("De 20 finalisten", "Zij staan op 29 januari in de finale", await grid(finalists)), text: `De 20 finalisten van het 51e LVK zijn bekend: ${names(finalists)}.\n\nZit jouw favoriet erbij?` };
  if (!fresh) return null;

  const next = EVENTS.find((e) => e.date >= date);
  switch (new Date(date).getUTCDay()) {
    case 1: {
      const rows = risers(weekAgo);
      if (rows.length < 5 || weekAgo === previous) return spotlight();
      const week = Date.parse(lastDate) - Date.parse(weekAgo) === 7 * 864e5;
      const s = await riserSlide(week ? "Stijgers van de week" : "Grootste stijgers", weekAgo, rows);
      return { ...s, text: `De grootste stijgers sinds ${dayName(weekAgo)}, in procenten:\n\n${s.text}` };
    }
    case 4:
      if (next?.semi) return top("Voorbeschouwing", `Meest gestreamd in ${next.name.toLowerCase()}`, artists.filter((a) => a.semiFinal === next.semi), 5, `${daysUntil(next.date) === 1 ? "Morgen" : `Op ${dayName(next.date)}`} is ${next.name.toLowerCase()}. Deze vijf nummers zijn tot nu toe het meest gestreamd:`);
      if (finalists.length === 20) return top("Voorbeschouwing", "Meest gestreamde finalisten", finalists, 5, "Morgen is de finale. Deze vijf finalisten zijn tot nu toe het meest gestreamd:");
      return spotlight();
    case 6: return top("De top 10", `Meest gestreamd voor het LVK 2027`, artists, 10, "De top 10 van dit moment, YouTube en Spotify samen:");
    case 0: {
      const groups = [1, 2, 3].map((n) => ranked(artists.filter((a) => a.semiFinal === n)).slice(0, 3));
      const html = await Promise.all(groups.map(async (g, i) => `<h3>Halve finale ${i + 1}</h3>${(await Promise.all(g.map(async (a, j) => `<div class="row"><i class="m${j + 1}">${j + 1}</i>${await cover(a)}<div class="t"><b>${escape(a.artist)}</b></div><div class="v">${count(a.total)}</div></div>`))).join("")}`));
      return {
        html: slide("Top 3 per halve finale", "", `<style>h3{font-weight:800;font-size:33px;margin:14px 0 0;color:#fde68a}.row{padding:6px 0}.row img,.row .none{width:62px;height:62px;border-radius:12px}.row i{width:48px;line-height:48px;font-size:27px}.t b{font-size:33px}.v{font-size:33px}</style>${html.join("")}`),
        text: `De top 3 per halve finale:\n\n${groups.map((g, i) => `Halve finale ${i + 1}: ${names(g)}`).join("\n")}`
      };
    }
    default: return spotlight();
  }
}

const chrome = ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((file) => fs.existsSync(file));
function render(html, file) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "post-"));
  const page = path.join(folder, "post.html");
  fs.writeFileSync(page, `<!DOCTYPE html><meta charset="utf-8"><style>${STYLE}</style>${html}`);
  execFileSync(chrome, ["--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${folder}/profiel`,
    "--window-size=1080,1350", `--screenshot=${path.resolve(file)}`, `file://${page}`], { stdio: "ignore", timeout: 60000 });
  fs.rmSync(folder, { recursive: true, force: true });
  if (fs.readFileSync(file).readUInt16BE(0) !== 0xffd8) throw new Error(`${file} is geen JPEG; Instagram accepteert alleen JPEG`);
}

const marker = `LVK Monitor · ${dayName(date, { day: "numeric", month: "long", year: "numeric" })}`; // herkenning in de tekst, tegen dubbele posts

async function make() {
  if (!chrome) throw new Error("Geen Chrome gevonden");
  const slides = [await news()];
  if (date === LAST_DAY) {
    slides.push(await top("De eindstand", "Meest gestreamd voor het LVK 2027", artists, 10, "De eindstand van de streams:"));
  } else {
    const rows = fresh && previous ? risers(previous) : [];
    if (rows.length === 5) {
      const s = await riserSlide("Stijgers van vandaag", previous, rows);
      slides.push({ ...s, text: `📈 Stijgers van vandaag: ${rows.slice(0, 3).map((g) => `${g.artist.artist} (${percent(g.percent)})`).join(", ")}` });
    }
    const countdown = countdownSlide();
    slides.push(countdown && { ...countdown, text: `⏳ ${countdown.text}` });
  }
  const post = slides.filter(Boolean);
  if (!fresh) console.log(`::warning::Geen volledige cijfers van ${date} (laatste: ${lastDate}); de post bevat geen stand van vandaag.`);
  const folder = `${FOLDER}/${date}`;
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  post.forEach((s, i) => render(s.html, `${folder}/${i + 1}.jpg`));
  const caption = [...post.map((s) => s.text), "De volledige stand vind je via de link in de bio.", `${marker}\nOnafhankelijk, geen officieel LVK-account. Streams zeggen niets over de uitslag.`, (config.hashtags ?? []).map((tag) => `#${String(tag).replace(/^#/, "")}`).join(" ")].filter(Boolean).join("\n\n");
  if (caption.length > 2200) throw new Error("De tekst is te lang voor Instagram");
  writeJson(`${folder}/post.json`, { datum: date, beelden: post.length, uitgelicht: post[0].uitgelicht, finalisten: post[0].finalisten, tekst: caption });
  // Oude beelden opruimen: Instagram heeft een eigen kopie.
  for (const old of fs.readdirSync(FOLDER)) if (/^\d{4}-\d{2}-\d{2}$/.test(old) && old < shiftDay(date, -7)) fs.rmSync(`${FOLDER}/${old}`, { recursive: true });
  console.log(`${post.length} beelden gemaakt in ${folder}\n\n${caption}`);
}

async function wait(minutesBefore) {
  const clock = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date());
  const part = (type) => Number(clock.find((p) => p.type === type).value);
  const [hour, minute] = config.tijd.split(":").map(Number);
  const seconds = (hour * 60 + minute - minutesBefore) * 60 - (part("hour") * 3600 + part("minute") * 60 + part("second"));
  if (seconds > 5 * 3600) throw new Error(`Het duurt nog te lang tot ${config.tijd}`);
  console.log(seconds > 0 ? `Wachten: nog ${Math.ceil(seconds / 60)} minuten.` : "Het is al tijd.");
  if (seconds > 0) await sleep(seconds);
}

// ---- Plaatsen ----
const token = (process.env.INSTAGRAM_TOKEN ?? "").replace(/[\s"']/g, ""); // spaties, regeleinden en aanhalingstekens van het plakken
// Twee soorten sleutels: "Unified login" (begint met EA) en het oudere "Instagram login" (begint met IG).
const unified = /^EA/.test(token);
const API = `https://graph.${unified ? "facebook" : "instagram"}.com/v27.0/`;
// Omschrijft wat er is ingevuld zonder iets van de sleutel zelf te tonen: de logs zijn openbaar.
function tokenKind() {
  if (unified || /^IG/.test(token)) return `een sleutel van ${unified ? "Unified login" : "Instagram login"}${token.length < 100 ? ", maar hij is erg kort; waarschijnlijk niet helemaal gekopieerd" : ""}`;
  if (/^[0-9a-f]{32}$/.test(token)) return "een app-geheim (App secret); nodig is de sleutel van Generate token";
  if (/^\d+$/.test(token)) return "een nummer (ID); nodig is de sleutel van Generate token";
  return "iets anders dan een toegangssleutel; die begint met EA of IG";
}
async function findAccount() {
  if (!unified) {
    const { user_id: id, username } = await api("me", { fields: "user_id,username" });
    return { id, username };
  }
  const { data = [] } = await api("me/assigned_instagram_accounts", {});
  if (data.length !== 1) throw new Error(`Deze sleutel hoort bij ${data.length} Instagramaccounts; dat moet er precies 1 zijn. Kies bij Generate token alleen het account van LVK Monitor.`);
  const { username } = await api(data[0].id, { fields: "username" });
  return { id: data[0].id, username };
}

async function api(route, params, method = "GET") {
  const url = new URL(API + route);
  const request = { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000) };
  if (method === "POST") request.body = new URLSearchParams(params);
  else url.search = new URLSearchParams(params);
  const response = await fetch(url, request);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.error) throw new Error(`Instagram (${route.split("/").at(-1)}): ${result.error?.message ?? `HTTP ${response.status}`}${result.error?.code === 190 ? " – maak een nieuwe toegangssleutel (INSTAGRAM_TOKEN)" : ""}`);
  return result;
}

async function publicUrl(file) {
  const hash = (data) => crypto.createHash("sha256").update(data).digest("hex");
  const own = hash(fs.readFileSync(file)), url = `${SITE}${file}?v=${own.slice(0, 8)}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (response?.ok && hash(Buffer.from(await response.arrayBuffer())) === own) return url;
    await sleep(15);
  }
  throw new Error(`${url} staat na 10 minuten nog niet online`);
}

async function ready(id) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { status_code: code, status: detail } = await api(id, { fields: "status_code,status" });
    if (code === "FINISHED") return;
    if (code === "ERROR" || code === "EXPIRED") throw new Error(`Instagram kon het beeld niet verwerken: ${detail}`);
    await sleep(5);
  }
  throw new Error("Instagram was niet op tijd klaar met verwerken");
}

async function publish() {
  if (!token) throw new Error("INSTAGRAM_TOKEN ontbreekt");
  if (status.geplaatst[date]) return console.log("De post van vandaag is al geplaatst.");
  const post = readJson(`${FOLDER}/${date}/post.json`);
  const { id: account, username } = await findAccount();
  const done = async () => (await api(`${account}/media`, { fields: "id,caption", limit: 10 })).data?.find((m) => m.caption?.includes(marker))?.id;
  let id = await done();
  if (id) console.log("::notice::De post van vandaag stond al op Instagram.");
  else {
    const urls = [];
    for (let i = 1; i <= post.beelden; i++) urls.push(await publicUrl(`${FOLDER}/${date}/${i}.jpg`));
    let container;
    if (urls.length === 1) container = await api(`${account}/media`, { image_url: urls[0], caption: post.tekst }, "POST");
    else {
      const children = [];
      for (const url of urls) children.push((await api(`${account}/media`, { image_url: url, is_carousel_item: "true" }, "POST")).id);
      for (const child of children) await ready(child);
      container = await api(`${account}/media`, { media_type: "CAROUSEL", children: children.join(","), caption: post.tekst }, "POST");
    }
    await ready(container.id);
    try {
      id = (await api(`${account}/media_publish`, { creation_id: container.id }, "POST")).id;
    } catch (error) {
      // Soms is de post toch geplaatst: eerst kijken, nooit blind opnieuw proberen.
      await sleep(20);
      id = await done();
      if (!id) throw error;
    }
    console.log(`::notice::Geplaatst op @${username}.`);
  }
  status.geplaatst[date] = { id, ...(post.uitgelicht && { uitgelicht: post.uitgelicht }), ...(post.finalisten && { finalisten: true }) };
  writeJson(STATUS, status);
}

// Controleert de koppeling zonder iets te plaatsen: een klaargezet beeld verloopt vanzelf.
async function test() {
  if (!token) throw new Error("INSTAGRAM_TOKEN ontbreekt");
  console.log(`In INSTAGRAM_TOKEN staat: ${tokenKind()}.`);
  const { id: account, username } = await findAccount();
  console.log(`Sleutel werkt: @${username}.`);
  const container = await api(`${account}/media`, { image_url: `${SITE}assets/share/home.jpg`, caption: "Test" }, "POST");
  await ready(container.id);
  console.log("::notice::De koppeling werkt: Instagram heeft een beeld opgehaald en klaargezet. Er is niets geplaatst.");
}

// Uitkomst voor de workflow: moet er vandaag geplaatst worden?
function check() {
  const reason = date > LAST_DAY ? "het LVK is voorbij" : config.pauze ? "de pauze staat aan" : config.overslaan?.includes(date) ? "deze dag wordt overgeslagen" : status.geplaatst[date] ? "er is vandaag al geplaatst" : null;
  if (reason) console.log(`::notice::Geen post: ${reason}.`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `door=${!reason}\n`);
}

const commands = { maken: make, wachten: () => wait(Number(args[0] ?? 0)), plaatsen: publish, testen: test, controleren: check };
if (!commands[command]) throw new Error(`Kies uit: ${Object.keys(commands).join(", ")}`);
await commands[command]();
