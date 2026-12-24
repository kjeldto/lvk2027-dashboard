import fs from "node:fs";
import path from "node:path";

const apiKey = process.env.YOUTUBE_API_KEY;
if (!apiKey) {
  console.error("YOUTUBE_API_KEY ontbreekt.");
  process.exit(1);
}

const artistsPath = path.resolve("data/artists.json");
const snapshotsPath = path.resolve("data/snapshots.json");

const artists = JSON.parse(fs.readFileSync(artistsPath, "utf8"));
const snapshots = JSON.parse(fs.readFileSync(snapshotsPath, "utf8"));

const ids = [...new Set(artists.map((a) => a.youtubeVideoId).filter(Boolean))];
const viewMap = new Map();

for (let i = 0; i < ids.length; i += 50) {
  const chunk = ids.slice(i, i + 50);
  const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(chunk.join(","))}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`YouTube API fout: ${res.status} ${res.statusText}`);
  }
  const data = await res.json();
  for (const item of data.items ?? []) {
    viewMap.set(item.id, Number(item.statistics?.viewCount ?? 0));
  }
}

const today = new Date().toISOString().slice(0, 10);

for (const artist of artists) {
  if (!artist.youtubeVideoId) continue;
  const youtubeViews = viewMap.get(artist.youtubeVideoId) ?? null;
  if (youtubeViews === null) continue;

  const existingIndex = snapshots.findIndex(
    (s) => s.date === today && s.number === artist.number
  );

  if (existingIndex >= 0) {
    snapshots[existingIndex].youtube = youtubeViews;
  } else {
    snapshots.push({
      date: today,
      number: artist.number,
      youtube: youtubeViews,
      spotify: null
    });
  }
}

fs.writeFileSync(snapshotsPath, `${JSON.stringify(snapshots, null, 2)}\n`, "utf8");
console.log(`Opgeslagen voor ${today}: ${viewMap.size} video's verwerkt.`);
