// Haalt Spotify-streams op via de API van MyStreamCount (RapidAPI: "Spotify Stream Count").
// Het abonnement heeft een vast maandtegoed. De API meldt bij elk antwoord hoeveel er over is;
// het script verdeelt dat over de resterende dagen en stopt voor het tegoed op is, zodat er
// nooit bijbetaald hoeft te worden. Bij 5000 per maand passen alle nummers elke dag.
// Eén opvraging levert alle bekende dagcijfers van één nummer, dus gemiste dagen worden aangevuld.
import fs from "node:fs";

const HOST = "spotify-stream-count.p.rapidapi.com";
const RESERVE_SHARE = 0.04; // dit deel van het maandtegoed blijft altijd ongebruikt
const MAX_TRIES = 3; // per nummer, bij een tijdelijke storing
const MAX_FAILURES_IN_A_ROW = 3;
const ARTISTS = "data/artists.json";
const SNAPSHOTS = "data/snapshots.json";
const STATUS = "data/spotify-status.json";
const UPDATED = "data/updated.json";

const apiKey = process.env.RAPIDAPI_KEY;
if (!apiKey) {
  console.error("RAPIDAPI_KEY ontbreekt. Voeg dit secret toe onder Settings -> Secrets and variables -> Actions.");
  process.exit(1);
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");

const artists = readJson(ARTISTS);
const snapshots = readJson(SNAPSHOTS);
const status = fs.existsSync(STATUS) ? readJson(STATUS) : { quota: null, day: null, usedToday: 0, tracks: {} };

const now = Date.now();
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(now);
if (status.day !== today) {
  status.day = today;
  status.usedToday = 0;
}
// Na de resetdatum is het oude tegoed niet meer geldig; de eerste opvraging geeft het nieuwe door.
if (status.quota && Date.parse(status.quota.resetAt) <= now) status.quota = null;

const trackId = (artist) =>
  /\/track\/([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(artist.myStreamCountUrl ?? "")?.[1] ?? null;

const finalists = artists.filter((a) => a.finalist === true);
const finalistsKnown = finalists.length === 20;
const lastAttempt = (artist) => {
  const track = status.tracks[artist.number];
  return track?.trackId === trackId(artist) ? track.lastAttempt : ""; // nieuwe link = opnieuw ophalen
};

// Alleen bij een handmatige start: ook nummers die vandaag al zijn opgehaald. De daglimiet blijft gelden.
const again = process.env.SPOTIFY_AGAIN === "true";
const withoutLink = artists.filter((a) => !trackId(a));
const queue = artists
  .filter((a) => trackId(a) && (again || lastAttempt(a) !== today))
  .sort(
    (a, b) =>
      (finalistsKnown ? Number(b.finalist === true) - Number(a.finalist === true) : 0) ||
      lastAttempt(a).localeCompare(lastAttempt(b)) ||
      a.number - b.number
  );

const reserve = () => Math.ceil(status.quota.limit * RESERVE_SHARE);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function mayRequest() {
  if (!status.quota) return true;
  const { remaining, resetAt } = status.quota;
  const RESERVE = reserve();
  if (remaining <= RESERVE) return false;
  const daysLeft = Math.max(1, Math.ceil((Date.parse(resetAt) - now) / 86_400_000));
  const allowedToday = Math.ceil((remaining + status.usedToday - RESERVE) / daysLeft);
  return status.usedToday < allowedToday;
}

function updateQuota(headers) {
  const number = (name) => {
    const value = headers.get(name);
    return value === null || value === "" || Number.isNaN(Number(value)) ? null : Number(value);
  };
  const limit = number("x-ratelimit-requests-limit");
  const remaining = number("x-ratelimit-requests-remaining");
  const reset = number("x-ratelimit-requests-reset");
  if (limit === null || remaining === null || reset === null) return false;
  status.quota = { limit, remaining, resetAt: new Date(Date.now() + reset * 1000).toISOString() };
  return true;
}

function saveHistory(artist, history) {
  for (const { date, streams } of history) {
    const row = snapshots.find((s) => s.date === date && s.number === artist.number);
    if (row) row.spotify = streams;
    else snapshots.push({ date, number: artist.number, youtube: null, spotify: streams });
  }
}

const validHistory = (data) =>
  Array.isArray(data) &&
  data.length > 0 &&
  data.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d?.date) && Number.isInteger(d.streams) && d.streams >= 0);

let succeeded = 0;
let failed = 0;
let failuresInARow = 0;
let fatal = null;

for (const artist of queue) {
  if (!mayRequest()) break;
  const id = trackId(artist);
  const label = `#${artist.number} ${artist.artist}`;
  const previous = status.tracks[artist.number];
  const track = { trackId: id, lastAttempt: today, lastSuccess: previous?.trackId === id ? previous.lastSuccess : null, error: null };
  let quotaKnown = false;

  try {
    let res;
    for (let attempt = 1; ; attempt++) {
      let problem = null;
      res = null;
      status.usedToday++;
      if (status.quota) status.quota.remaining--;
      try {
        res = await fetch(`https://${HOST}/v1/spotify/tracks/${id}/streams`, {
          headers: { "X-RapidAPI-Key": apiKey, "X-RapidAPI-Host": HOST },
          signal: AbortSignal.timeout(30_000)
        });
        quotaKnown = updateQuota(res.headers);
      } catch (error) {
        problem = error;
      }
      // 429 met genoeg tegoed betekent: te snel achter elkaar.
      const temporary = problem || res.status >= 500 || (res.status === 429 && status.quota?.remaining > reserve());
      if (!temporary || attempt === MAX_TRIES || !mayRequest()) {
        if (problem) throw problem;
        break;
      }
      await pause(5000 * attempt);
    }
    if (res.status === 401 || res.status === 403) {
      fatal = `De API weigert de sleutel (${res.status}). Controleer het secret RAPIDAPI_KEY en je abonnement op RapidAPI.`;
      break;
    }
    if (res.status === 429) {
      fatal = "De API weigert meer opvragingen (429): het tegoed is op of het gaat te snel.";
      break;
    }
    if (!res.ok) throw new Error(`API-fout ${res.status}`);
    const history = await res.json();
    if (!validHistory(history)) throw new Error("Geen bruikbare cijfers ontvangen");

    saveHistory(artist, history);
    track.lastSuccess = today;
    succeeded++;
    failuresInARow = 0;
    const latest = history.reduce((a, b) => (a.date > b.date ? a : b));
    console.log(`OK      ${label}: ${latest.streams} streams op ${latest.date}`);
  } catch (error) {
    track.error = error.name === "TimeoutError" ? "Geen antwoord binnen 30 seconden" : error.message;
    failed++;
    failuresInARow++;
    console.log(`MISLUKT ${label}: ${track.error}`);
  }
  status.tracks[artist.number] = track;

  if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
    fatal = `${MAX_FAILURES_IN_A_ROW} nummers achter elkaar mislukt; gestopt om tegoed te sparen.`;
    break;
  }
  if (!quotaKnown && !status.quota) {
    fatal = "De API gaf geen tegoed door; gestopt om geen limiet te overschrijden.";
    break;
  }
  await pause(1100); // rustig na elkaar
}

snapshots.sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);
writeJson(SNAPSHOTS, snapshots);
writeJson(STATUS, status);
if (succeeded) writeJson(UPDATED, { ...(fs.existsSync(UPDATED) ? readJson(UPDATED) : {}), spotify: new Date().toISOString() });

const neverFetched = artists.filter((a) => trackId(a) && !status.tracks[a.number]?.lastSuccess).length;
console.log(`\nVandaag opgehaald: ${succeeded}, mislukt: ${failed}, nog zonder cijfer: ${neverFetched}.`);
if (withoutLink.length) console.log(`Niet op Spotify: ${withoutLink.map((a) => `#${a.number} ${a.artist}`).join(", ")}.`);
if (status.quota) console.log(`Tegoed: nog ${status.quota.remaining} van ${status.quota.limit}, vernieuwt op ${status.quota.resetAt.slice(0, 10)}.`);
if (fatal) console.error(`\n${fatal}`);
if (fatal || (failed > 0 && succeeded === 0)) process.exitCode = 1;
