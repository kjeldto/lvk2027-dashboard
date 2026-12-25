// Haalt één keer per dag de YouTube-weergaven op via de officiële YouTube Data API v3.
import fs from "node:fs";

const ARTISTS = "data/artists.json";
const SNAPSHOTS = "data/snapshots.json";
const UPDATED = "data/updated.json";

const apiKey = process.env.YOUTUBE_API_KEY;
if (!apiKey) {
  console.error("YOUTUBE_API_KEY ontbreekt. Voeg dit secret toe onder Settings -> Secrets and variables -> Actions.");
  process.exit(1);
}

const artists = JSON.parse(fs.readFileSync(ARTISTS, "utf8"));
const snapshots = JSON.parse(fs.readFileSync(SNAPSHOTS, "utf8"));
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(new Date());

// Een los video-ID mag, maar een hele YouTube-link werkt ook.
function videoId(artist) {
  const value = (artist.youtubeVideoId ?? "").trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  return /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/)([\w-]{11})(?![\w-])/.exec(value)?.[1] ?? null;
}

const ids = [...new Set(artists.map(videoId).filter(Boolean))];
const views = new Map();
const published = new Map();
const failedIds = new Set();
let apiError = null;

for (let i = 0; i < ids.length; i += 50) {
  const chunk = ids.slice(i, i + 50);
  try {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet&id=${chunk.join(",")}`, {
      headers: { "X-Goog-Api-Key": apiKey },
      signal: AbortSignal.timeout(30_000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${data.error?.message ?? res.statusText}`);
    for (const item of data.items ?? []) {
      const count = item.statistics?.viewCount;
      if (count !== undefined) views.set(item.id, Number(count));
      if (item.snippet?.publishedAt) published.set(item.id, new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(new Date(item.snippet.publishedAt)));
    }
  } catch (error) {
    apiError = error.message;
    chunk.forEach((id) => failedIds.add(id));
  }
}

const unavailable = [];
const notFound = [];
let saved = 0;
for (const artist of artists) {
  const id = videoId(artist);
  const label = `#${artist.number} ${artist.artist}`;
  if (!id) {
    unavailable.push(label);
    continue;
  }
  if (!views.has(id)) {
    if (!failedIds.has(id)) notFound.push(`${label} (${id})`);
    continue;
  }
  const row = snapshots.find((s) => s.date === today && s.number === artist.number);
  if (row) row.youtube = views.get(id);
  else snapshots.push({ date: today, number: artist.number, youtube: views.get(id), spotify: null });
  saved++;
}

if (saved) {
  snapshots.sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);
  fs.writeFileSync(SNAPSHOTS, `${JSON.stringify(snapshots, null, 2)}\n`, "utf8");
  const updated = fs.existsSync(UPDATED) ? JSON.parse(fs.readFileSync(UPDATED, "utf8")) : {};
  updated.youtube = new Date().toISOString();
  fs.writeFileSync(UPDATED, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
}

console.log(`YouTube ${today}: ${saved} nummers opgeslagen.`);
if (unavailable.length) console.log(`Geen video ingevuld: ${unavailable.join(", ")}.`);
if (notFound.length) console.log(`::warning::Video niet gevonden of zonder teller: ${notFound.join(", ")}.`);
// Ter controle van releaseDate: staat de video op een andere dag online dan in de lijst?
const listed = (artist) => (artist.releaseDate ?? "").split("-").reverse().map((part) => part.padStart(2, "0")).join("-");
const different = artists.filter((a) => published.has(videoId(a)) && published.get(videoId(a)) !== listed(a));
for (const a of different) console.log(`Datum wijkt af: #${a.number} ${a.artist}: lijst ${listed(a)}, YouTube ${published.get(videoId(a))}`);
if (apiError) console.error(`YouTube API-fout: ${apiError}`);
if (apiError || saved === 0) {
  if (!apiError) console.error("Geen enkele video gevonden.");
  process.exitCode = 1;
}
