// Programmacode van de LVK Monitor; wordt gedeeld door index.html en alle deelnemerspagina's.
let artists = [];
let snapshots = [];
let streamsChart = null;

// Acht goed te onderscheiden kleuren; daarna dezelfde kleuren met een streeplijn.
const THEMES = {
  light: {
    lines: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    text: '#191919', muted: '#666666', grid: '#e7e7e7', surface: '#ffffff'
  },
  // Op een donkere achtergrond valt licht het meest op: daar is lichter dus meer.
  dark: {
    lines: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    text: '#f1f5f9', muted: '#b0bed0', grid: '#334155', surface: '#172033'
  }
};
const theme = () => THEMES[isDark() ? 'dark' : 'light'];
const DASHES = [[], [7, 4], [2, 3]];
const MAX_LINES = THEMES.light.lines.length * DASHES.length;
let chosen = new Set();
const LAST_DAY = '2027-01-30'; // laatste ophaling, gelijk aan LAST_DAY in .github/workflows/fetch-stats.yml
let mapData = null;
let activeTab = 'standings';
let mapSelected = null;
let mapRegion = null; // regio waarop is ingezoomd
let mapView = null; // deel van de kaart dat in beeld is: x, y, breedte, hoogte
let mapShown = null; // idem, tijdens het in- of uitzoomen
let mapPlace = null; // plaats waarvan het venstertje op de kaart open staat
let updated = {};

// De namen worden herhaald tot het hele scherm gevuld is, ook op grote monitoren; namen breken niet af.
function renderBackdrop() {
  if (!artists.length) return;
  const box = document.getElementById('backdrop');
  const text = box.firstElementChild;
  const names = artists.map(a => a.artist.replaceAll(' ', '\u00a0')).join('  •  ') + '  •  ';
  if (!text.textContent) text.textContent = names.repeat(4);
  for (let i = 0; i < 20 && text.offsetHeight < box.clientHeight + 80; i++) {
    text.textContent += names.repeat(Math.max(1, Math.ceil(text.textContent.length / names.length * (box.clientHeight + 80 - text.offsetHeight) / text.offsetHeight)));
  }
}
addEventListener('resize', renderBackdrop);
addEventListener('resize', () => { if (mapSelected) renderPlace(mapHeights); });
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (mapSelected) closePlace(true); else if (mapRegion) zoomRegion(null, true); });

// De kaart is het zwaarste onderdeel en wordt pas opgehaald als iemand dat tabblad opent.
let mapLoading = null;
function loadMap() {
  return mapLoading ??= loadJson('gemeenten').then(data => {
    mapData = data;
    if (!data) mapLoading = null; // volgende keer opnieuw proberen
  });
}

// Tekent alleen het tabblad dat open staat; de rest volgt pas als het nodig is.
async function drawTab(name) {
  if (!artists.length) return;
  if (name === 'overview' && !document.getElementById('overviewList').children.length) renderOverview();
  if (name === 'sources') renderSources();
  if (name === 'releases') renderReleases();
  if (name === 'streams') {
    if (!document.getElementById('chartPicker').children.length) renderChartPicker();
    renderStreamsChart();
  }
  if (name === 'map') {
    await loadMap();
    if (activeTab === 'map') renderMap();
  }
}

async function loadData() {
  // Het ophalen is al begonnen in de kop van de pagina.
  const [a, s, u] = await Promise.all(earlyData);
  artists = a || [];
  snapshots = s || [];
  updateParty();
  renderBackdrop();
  updated = u || {};
  if (ARTIST) {
    renderArtist();
    document.documentElement.classList.remove('loading');
    return;
  }
  if (finalistsKnown()) {
    document.querySelectorAll('[data-group]').forEach(bar => {
      const button = bar.lastElementChild.cloneNode();
      button.dataset.value = 'finalists';
      button.textContent = 'Finale';
      button.setAttribute('aria-label', 'Finale: de 20 finalisten');
      button.title = 'De 20 finalisten; nog een keer kiezen toont alles';
      button.setAttribute('onclick', `pickGroup('${bar.dataset.group}', 'finalists')`);
      bar.append(button);
    });
    groups.standings = 'finalists';
  }
  Object.assign(groups, history.state?.groups); // keuze van vóór het openen van een deelnemerspagina
  sorting = history.state?.sorting ?? sorting;
  showGroups();
  renderStandings();
  mapSelected = history.state?.map ?? null;
  document.documentElement.classList.remove('loading');
  await drawTab(activeTab);
  if (history.state?.y) scrollTo(0, history.state.y);
}

const formatDate = d => d.split('-').reverse().join('-');
const formatCount = n => n.toLocaleString('nl-NL');
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());
const seasonOver = () => today() > LAST_DAY;
const finalistsKnown = () => artists.filter(a => a.finalist === true).length === 20;

const available = (a, source) =>
  source === 'youtube' ? !!a.youtubeVideoId && a.youtubeVideoId !== '-' : (a.spotifyUrl || '').startsWith('https://');

// Alle echte metingen van een nummer bij één bron, oudste eerst.
const readings = (a, source) => snapshots
  .filter(s => s.number === a.number && Number.isFinite(s[source]))
  .map(s => ({ date: s.date, value: s[source] }))
  .sort((x, y) => x.date.localeCompare(y.date));

const releaseDate = a => {
  const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(a.releaseDate || '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};
// Dagen vanaf de release tot een meting; op de releasedag zelf telt het als één dag.
const daysOnline = (a, date) => Math.max(1, Math.round((Date.parse(date) - Date.parse(releaseDate(a))) / 86400000));

function standing(a) {
  const result = { artist: a };
  for (const source of ['youtube', 'spotify']) {
    const list = available(a, source) ? readings(a, source) : [];
    const last = list.at(-1);
    const previous = list.at(-2);
    result[source] = {
      available: available(a, source), list, last,
      growth: last && previous ? last.value - previous.value : null, previous
    };
  }
  const { youtube, spotify } = result;
  const known = [youtube, spotify].filter(s => s.last);
  result.total = known.length ? known.reduce((sum, s) => sum + s.last.value, 0) : null;
  // Per bron delen door de dagen tot de eigen meting, zodat een ouder cijfer eerlijk meetelt.
  const released = known.length && releaseDate(a);
  result.perDay = released ? Math.round(known.reduce((sum, s) => sum + s.last.value / daysOnline(a, s.last.date), 0)) : null;
  result.days = released ? daysOnline(a, known.map(s => s.last.date).sort().at(-1)) : null;
  result.provisional = [youtube, spotify].some(s => s.available && !s.last) ||
    !!(youtube.last && spotify.last && spotify.last.date < youtube.last.date);
  return result;
}

// Stand op een eerdere dag. Was een bron toen nog onbekend, dan telt de eerste bekende
// meting, zodat een nieuw opgehaald cijfer geen schijnbare sprong veroorzaakt.
function valueOn(row, metric, date) {
  const at = source => {
    const list = row[source].list;
    const reading = list.filter(r => r.date <= date).at(-1) || list[0];
    if (!reading) return null;
    return metric === 'perDay' ? reading.value / daysOnline(row.artist, reading.date) : reading.value;
  };
  if (metric === 'perDay' && !releaseDate(row.artist)) return null;
  if (metric === 'youtube' || metric === 'spotify') return at(metric);
  const values = [at('youtube'), at('spotify')].filter(v => v !== null);
  if (!values.length) return null;
  const sum = values.reduce((x, y) => x + y, 0);
  return metric === 'perDay' ? Math.round(sum) : sum;
}

// De laatste eerdere dag waarop bijna alle nummers een cijfer kregen. Een dag met maar een
// paar cijfers telt niet mee, want dan lijken nummers te stijgen of dalen door ontbrekende cijfers.
function comparisonDay(rows, metric) {
  const sources = metric === 'youtube' || metric === 'spotify' ? [metric] : ['youtube', 'spotify'];
  const latest = sources.flatMap(s => rows.map(r => r[s].last?.date ?? '')).sort().at(-1);
  const dates = [...new Set(sources.flatMap(s => rows.flatMap(r => r[s].list.map(x => x.date))))].filter(d => d < latest).sort();
  return dates.findLast(date => sources.every(s => {
    const known = rows.filter(r => r[s].last);
    return known.length && known.filter(r => r[s].list.some(x => x.date === date)).length >= known.length * 0.9;
  })) ?? null;
}

// Hoeveel plaatsen een nummer steeg (positief) of daalde (negatief); null zolang er niets te vergelijken is.
function placesMoved(rows, metric) {
  const date = ['total', 'perDay', 'youtube', 'spotify'].includes(metric) ? comparisonDay(rows, metric) : null;
  if (!date) return { date: null, moved: () => null };
  const now = ranks(rows, r => currentValue(r, metric)), before = ranks(rows, r => valueOn(r, metric, date));
  return { date, moved: number => (now.get(number) && before.get(number) ? before.get(number) - now.get(number) : null) };
}

function moveArrow(moved, date) {
  if (moved === null) return '';
  const places = `${Math.abs(moved)} ${Math.abs(moved) === 1 ? 'plaats' : 'plaatsen'}`, since = `sinds ${shortDay(date)}`;
  const [sign, color, text] = moved > 0 ? [`▲ ${moved}`, 'text-green-800', `${places} gestegen ${since}`]
    : moved < 0 ? [`▼ ${-moved}`, 'text-danger', `${places} gedaald ${since}`] : ['=', 'text-slate-500', `Gelijk gebleven ${since}`];
  return `<span class="font-semibold whitespace-nowrap ${color}" title="${text}"><span aria-hidden="true">${sign}</span><span class="sr-only">${text}</span></span>`;
}

const currentValue = (row, metric) =>
  metric === 'total' ? row.total :
  metric === 'perDay' ? row.perDay :
  metric.endsWith('Growth') ? row[metric.replace('Growth', '')].growth :
  row[metric].last?.value ?? null;

function ranks(rows, value) {
  const values = rows.map(value).filter(v => v !== null);
  return new Map(rows.map(row => {
    const v = value(row);
    return [row.artist.number, v === null ? null : 1 + values.filter(x => x > v).length];
  }));
}

function sourceCell(source, data, compact) {
  const name = compact ? `${source === 'youtube' ? 'YouTube' : 'Spotify'}: ` : '';
  if (!data.last) return `<span class="text-slate-500" title="${data.available ? 'Nog niet opgehaald' : 'Niet beschikbaar'}">${name}–</span>`;
  // MyStreamCount geeft 0 zolang een nummer minder dan 1.000 streams heeft.
  const count = source === 'spotify' && data.last.value === 0 ? '&lt; 1.000' : formatCount(data.last.value);
  const growth = data.growth === null ? '' :
    `<span class="${data.growth > 0 ? 'text-green-800' : 'text-slate-500'}" title="Sinds ${formatDate(data.previous.date)}">${data.growth > 0 ? '+' : ''}${formatCount(data.growth)}</span>`;
  return compact
    ? `<span class="text-slate-700">${name}${count}</span>${growth ? ` <span>(${growth})</span>` : ''}`
    : `<div class="font-medium">${count}</div><div class="text-xs whitespace-nowrap">${growth}</div>`;
}

// Gekozen halve finale per tabblad: 'all', '1', '2', '3' of (zodra bekend) 'finalists'.
const groups = { standings: 'all' };
const inGroup = (a, group) => group === 'all' || (group === 'finalists' ? a.finalist === true : String(a.semiFinal) === group);

function showGroups() {
  document.querySelectorAll('[data-group] button').forEach(b =>
    b.setAttribute('aria-pressed', groups[b.parentElement.dataset.group] === b.dataset.value));
}

// Nog een keer op de gekozen knop: terug naar alle deelnemers.
function pickGroup(tab, value) {
  groups[tab] = groups[tab] === value ? 'all' : value;
  showGroups();
  renderStandings();
}

// ---- Sorteren op een kolomkop: nog een keer kiezen draait de volgorde om ----
let sorting = { key: 'total', down: true };
const SORT_VALUES = {
  position: (r, rank) => rank, artist: r => r.artist.artist, final2026: r => r.artist.lvk2026?.finalRank ?? null,
  city: r => r.artist.city, region: r => r.artist.region,
  youtube: r => currentValue(r, 'youtube'), spotify: r => currentValue(r, 'spotify'), perDay: r => r.perDay, total: r => r.total
};
const highestFirst = key => ['youtube', 'spotify', 'perDay', 'total'].includes(key);

function sortStandings(key) {
  sorting = { key, down: sorting.key === key ? !sorting.down : highestFirst(key) };
  renderStandings();
}

function sortRows(rows, now) {
  const { key, down } = sorting, value = r => SORT_VALUES[key](r, now.get(r.artist.number));
  return [...rows].sort((x, y) => {
    const a = value(x), b = value(y);
    // Zonder waarde altijd onderaan; bij een gelijke waarde telt de positie.
    const order = (a === null) - (b === null) || (a === null ? 0 : (typeof a === 'string' ? a.localeCompare(b, 'nl', { sensitivity: 'base' }) : a - b) * (down ? -1 : 1));
    return order || (now.get(x.artist.number) ?? Infinity) - (now.get(y.artist.number) ?? Infinity) || x.artist.number - y.artist.number;
  });
}

function showSorting() {
  document.querySelectorAll('[data-sort]').forEach(button => {
    const active = button.dataset.sort === sorting.key, th = button.closest('th');
    button.dataset.order = active ? (sorting.down ? 'down' : 'up') : '';
    if (th) th.ariaSort = active ? (sorting.down ? 'descending' : 'ascending') : 'none';
    else button.setAttribute('aria-pressed', active);
  });
}


function renderStandings() {
  const group = groups.standings;
  const rows = artists
    .filter(a => inGroup(a, group))
    .map(standing);

  // De positie gaat altijd over het totaal, ook als er op een andere kolom is gesorteerd.
  const now = ranks(rows, r => r.total);
  const { date: since, moved } = placesMoved(rows, 'total');
  showSorting();

  const describe = (label, source) => {
    if (!updated[source]) return `${label}: nog geen cijfers`;
    const at = new Date(updated[source]);
    const part = options => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', ...options }).format(at);
    return `${label}: bijgewerkt op ${part({ day: '2-digit', month: '2-digit', year: 'numeric' })} om ${part({ hour: '2-digit', minute: '2-digit' })} uur`;
  };
  const kind = seasonOver() ? 'Eindstand' : 'Tussenstand';
  document.getElementById('standingsTitle').textContent =
    group === 'finalists' ? `${kind} van de 20 finalisten` :
    group === 'all' ? `${kind} van de 60 halvefinalisten` : `${kind} halve finale ${group}`;
  document.getElementById('standingsUpdated').textContent =
    `${describe('YouTube', 'youtube')}\n${describe('Spotify', 'spotify')}${since ? `\n▲ ▼ plaatsen gestegen of gedaald sinds ${shortDay(since)}` : ''}`;

  const onSpotify = rows.filter(r => r.spotify.available);
  const spotifyKnown = onSpotify.filter(r => r.spotify.last).length;
  const note = document.getElementById('standingsNote');
  note.classList.toggle('hidden', spotifyKnown === onSpotify.length);
  note.textContent = `Spotify is nu bekend voor ${spotifyKnown} van de ${onSpotify.length} nummers en komt er stap voor stap bij. Tot die tijd telt bij de andere nummers alleen YouTube mee. Sorteer op YouTube voor een eerlijke vergelijking.`;

  document.getElementById('standingsBody').innerHTML = sortRows(rows, now).map(r => {
    const a = r.artist;
    const rank = now.get(a.number);
    return `
      <tr class="border-b last:border-b-0 border-slate-100 align-top">
        <td class="py-2.5 pl-4 pr-2"><div class="font-bold text-base">${rank ?? '–'}</div><div class="text-xs">${moveArrow(moved(a.number), since)}</div></td>
        <td class="py-2.5 pr-1 sm:pr-2 lg:pr-3">
          <div class="font-semibold"><a href="${artistPage(a)}" class="hover:underline">${a.artist}</a> <span class="inline-block align-baseline whitespace-nowrap rounded bg-slate-100 text-slate-600 px-1.5 text-xs font-semibold" title="Halve finale ${a.semiFinal}">HF ${a.semiFinal}</span>${finalBadge(a) && `<div class="sm:hidden my-0.5">${finalBadge(a)}</div>`}</div>
          <div class="text-slate-600">${a.title}</div>
          <div class="lg:hidden text-xs text-slate-500 mt-0.5">${a.city} · ${a.region.replace('/', '/<wbr>')}</div>
          <div class="sm:hidden text-xs mt-1 space-y-0.5">
            <div>${sourceCell('youtube', r.youtube, true)}</div>
            <div>${sourceCell('spotify', r.spotify, true)}</div>
          </div>
        </td>
        <td class="py-2.5 pr-2 lg:pr-3 hidden sm:table-cell">${finalBadge(a, '')}</td>
        <td class="py-2.5 pr-2 lg:pr-3 hidden lg:table-cell">${a.city}</td>
        <td class="py-2.5 pr-2 lg:pr-3 hidden lg:table-cell">${a.region}</td>
        <td class="py-2.5 pr-2 lg:pr-3 text-right tabular-nums hidden sm:table-cell">${sourceCell('youtube', r.youtube)}</td>
        <td class="py-2.5 pr-2 lg:pr-3 text-right tabular-nums hidden sm:table-cell">${sourceCell('spotify', r.spotify)}</td>
        <td class="py-2.5 pr-2 lg:pr-3 text-right tabular-nums hidden sm:table-cell">
          <div class="font-medium">${r.perDay === null ? '–' : formatCount(r.perDay)}</div>
          ${r.days === null ? '' : `<div class="text-xs text-slate-500 whitespace-nowrap" title="Release: ${a.releaseDate}">${r.days} ${r.days === 1 ? 'dag' : 'dagen'}</div>`}
        </td>
        <td class="py-2.5 pr-4 text-right tabular-nums">
          <div class="font-bold">${r.total === null ? '–' : formatCount(r.total)}</div>
          ${r.total !== null && r.provisional ? '<div class="text-xs text-slate-500">voorlopig</div>' : ''}
          ${r.perDay === null ? '' : `<div class="sm:hidden text-xs text-slate-600 whitespace-nowrap">${formatCount(r.perDay)} per dag</div>`}
        </td>
      </tr>`;
  }).join('') || '<tr><td colspan="3" class="p-4 text-slate-600">Geen nummers gevonden.</td></tr>';
}

// Elke regio heeft een eigen kleur, van bijna leeg tot vol. shift schuift de regio iets
// los van de rest, zodat er op de kaart ruimte tussen de regio's zit.
const REGIONS = {
  'Noord-Limburg': { shift: [6, -22], label: ['end', 28], tints: ['#dbeafe', '#93c5fd', '#3b82f6', '#1d4ed8', '#1e3a8a'] },
  'Midden-Limburg': { shift: [0, 0], label: ['start', 482], tints: ['#ffedd5', '#fdba74', '#f97316', '#c2410c', '#7c2d12'] },
  'Westelijke Mijnstreek': { shift: [-10, 20], label: ['start', 572], tints: ['#ede9fe', '#c4b5fd', '#8b5cf6', '#6d28d9', '#4c1d95'] },
  'Parkstad Limburg': { shift: [22, 20], label: ['end', 481], tints: ['#d1fae5', '#6ee7b7', '#10b981', '#047857', '#064e3b'] },
  'Maastricht/Heuvelland': { shift: [0, 44], label: ['start', 672], tints: ['#fce7f3', '#f9a8d4', '#ec4899', '#be185d', '#831843'] },
  grey: { tints: ['#f1f5f9', '#cbd5e1', '#64748b', '#334155', '#0f172a'] }
};
const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));

// Hoe verder van de achtergrondkleur, hoe meer: donkerder in de lichte modus, lichter in de donkere.
function heatColor(region, share) {
  const tints = REGIONS[region].tints;
  const steps = (isDark() ? [...tints].reverse() : tints.slice(1)).map(rgb);
  const pos = Math.min(share, 1) * (steps.length - 1);
  const i = Math.min(Math.floor(pos), steps.length - 2);
  return steps[i].map((v, k) => Math.round(v + (steps[i + 1][k] - v) * (pos - i)));
}
// Zonder deelnemers: alleen een zweem van de regiokleur over de achtergrond.
const emptyColor = region => isDark()
  ? rgb(theme().surface).map((v, k) => Math.round(v + (rgb(REGIONS[region].tints[2])[k] - v) * 0.16))
  : rgb(REGIONS[region].tints[0]).map(v => Math.round(v + (255 - v) * 0.35));
const css = color => `rgb(${color.join(',')})`;
// Zwart of wit, welke van de twee het meeste contrast geeft.
function inkOn(color) {
  const [r, g, b] = color.map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#111111' : '#ffffff';
}

const shortCount = n => n >= 1000
  ? `${(n / 1000).toLocaleString('nl-NL', { minimumFractionDigits: n < 10000 ? 1 : 0, maximumFractionDigits: n < 10000 ? 1 : 0 })}k`
  : String(n);

function municipalityTotals() {
  const rows = artists.map(standing);
  return mapData.municipalities.map(m => {
    const acts = rows.filter(r => r.artist.municipality === m.name).sort((x, y) => (y.total ?? 0) - (x.total ?? 0));
    return { ...m, acts, count: acts.length, streams: acts.reduce((sum, r) => sum + (r.total ?? 0), 0) };
  });
}

// Toont de nummers van een gemeente in het venstertje op de kaart; nog een keer tikken sluit het.
function selectMunicipality(name, keyboard) {
  if (mapSelected === name && !mapPlace) return closePlace(keyboard);
  mapSelected = name;
  mapPlace = null;
  if (mapRegion && mapData.municipalities.find(m => m.name === name).region !== mapRegion) mapRegion = null;
  renderMap();
  showPopup(keyboard);
}

function showPopup(keyboard) {
  const popup = document.getElementById('mapPopup');
  popup.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (keyboard) popup.querySelector('button').focus({ preventScroll: true });
}

function textWidth(text, weight, size) {
  const ruler = document.createElement('canvas').getContext('2d');
  ruler.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return ruler.measureText(text).width;
}

const mapChoice = name => document.querySelector(`input[name="${name}"]:checked`).value;

// Alleen bij bediening met het toetsenbord verspringt de focus mee.
function zoomRegion(name, keyboard) {
  const before = mapRegion;
  mapRegion = name;
  mapPlace = null;
  mapSelected = null;
  renderMap();
  if (!keyboard) return;
  if (name) document.querySelector('#mapZoom button').focus({ preventScroll: true });
  else document.querySelector(`#mapSvg g[data-region="${before}"]`)?.focus({ preventScroll: true });
}

// Welk deel van de kaart past bij de gekozen regio?
function regionView(heights) {
  const { order, width, height } = mapGeometry();
  const full = [-8, -30, width + 16, height + 60];
  if (!mapRegion) return full;
  const blocks = order.filter(b => b.region === mapRegion);
  const xs = blocks.flatMap(b => b.points.map(p => p[0]));
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...blocks.flatMap(b => b.points.map(p => p[1] - heights[b.name]))) - 24;
  const bottom = Math.max(...blocks.flatMap(b => b.points.map(p => p[1]))) + 14;
  const w = Math.max(right - left + 50, full[2] / 2.4), h = Math.max(bottom - top, w * 0.75);
  return [(left + right - w) / 2, (top + bottom - h) / 2, w, h];
}

let zoomFrame = 0;
function showView(goal) {
  cancelAnimationFrame(zoomFrame);
  const svg = document.getElementById('mapSvg'), from = mapShown;
  const set = view => { mapShown = view; svg.setAttribute('viewBox', view.map(v => v.toFixed(1)).join(' ')); };
  if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches || from.every((v, i) => Math.abs(v - goal[i]) < 0.1)) return set(goal);
  const start = performance.now();
  const step = now => {
    const time = Math.min(1, Math.max(0, (now - start) / 600)), ease = 1 - (1 - time) ** 3;
    set(from.map((v, i) => v + (goal[i] - v) * ease));
    if (time < 1) zoomFrame = requestAnimationFrame(step);
  };
  set(from);
  zoomFrame = requestAnimationFrame(step);
}

function selectPlace(name, keyboard) {
  if (mapPlace === name) return closePlace(keyboard);
  const place = mapGeometry().pins.find(p => p.name === name);
  mapPlace = name;
  mapSelected = place.opens || place.municipality;
  renderMap();
  showPopup(keyboard);
}

function closePlace(keyboard) {
  const from = mapPlace ? `#mapSvg g[data-place="${mapPlace}"]` : `#mapTable button[data-name="${mapSelected}"]`;
  mapPlace = null;
  mapSelected = null;
  renderMap();
  if (keyboard) document.querySelector(from)?.focus({ preventScroll: true });
}

// Het venstertje staat bij het vlaggetje of het blok, altijd binnen de kaart.
function renderPlace(heights) {
  const popup = document.getElementById('mapPopup');
  popup.classList.toggle('hidden', !mapSelected);
  if (!mapSelected) return;
  const place = mapPlace && mapGeometry().pins.find(p => p.name === mapPlace);
  const block = mapGeometry().order.find(b => b.name === (place ? place.municipality : mapSelected));
  const acts = artists.filter(a => (place ? a.city === place.name : a.municipality === mapSelected)).map(standing).sort((x, y) => (y.total ?? 0) - (x.total ?? 0));
  const streams = acts.reduce((sum, r) => sum + (r.total ?? 0), 0);
  popup.setAttribute('aria-label', `Inzendingen uit ${place ? place.name : mapSelected}`);
  popup.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div><h3 class="text-base font-bold leading-tight">${place ? place.name : mapSelected}</h3>
      <p class="text-xs text-slate-600">${place ? `Gemeente ${mapSelected}` : `${block.region} · ${acts.length} ${acts.length === 1 ? 'inzending' : 'inzendingen'} · ${formatCount(streams)} streams`}</p></div>
      <button onclick="closePlace(event.detail === 0)" aria-label="Sluiten" class="shrink-0 -m-2 p-2 w-9 h-9 leading-none text-lg text-slate-600 hover:text-slate-900">×</button>
    </div>
    ${acts.length ? '' : '<p class="mt-1 text-slate-600">Geen inzendingen.</p>'}
    <ul class="mt-1 max-h-[60vh] overflow-y-auto divide-y divide-slate-200">${acts.map(r => `
      <li class="py-1.5"><a href="${artistPage(r.artist)}" class="flex justify-between gap-3 group"><span class="min-w-0"><span class="block font-semibold leading-tight group-hover:underline">${r.artist.artist}</span><span class="block text-xs text-slate-600">${r.artist.title}${place ? '' : ` (${r.artist.city})`}</span></span><span class="tabular-nums">${r.total === null ? '–' : formatCount(r.total)}</span></a></li>`).join('')}</ul>`;
  const box = document.getElementById('mapSvg').getBoundingClientRect(), base = place ? place.base : block.label;
  const scale = box.width / mapView[2];
  const x = (base[0] - mapView[0]) * scale, y = (base[1] - heights[block.name] - mapView[1]) * scale;
  const w = popup.offsetWidth, h = popup.offsetHeight;
  const left = Math.max(0, Math.min(box.width - w, x - w / 2));
  const above = y - (place ? 30 * scale * mapUnit : 14) - h - 4;
  popup.style.left = `${(left / box.width * 100).toFixed(2)}%`;
  popup.style.top = `${above > -40 ? above : y + 14}px`;
}

// ---- Kaart in 3D: elke gemeente is een blok; hoe meer, hoe hoger. ----
const MAP_ANGLE = -20 * Math.PI / 180, MAP_TILT = 0.66, MAP_TALL = 62, MAP_LOW = 6;
let mapShape = null; // vaste vormen, eenmalig berekend
let mapHeights = null; // hoogtes die nu te zien zijn
let mapFrame = 0;
let placedLabels = '', placedNames = '';
let mapUnit = 1; // ingezoomd wordt alles groter; tekst en vlaggetjes rekenen dat hiermee terug

function mapGeometry() {
  if (mapShape) return mapShape;
  const project = ([x, y]) => [x * Math.cos(MAP_ANGLE) - y * Math.sin(MAP_ANGLE), (x * Math.sin(MAP_ANGLE) + y * Math.cos(MAP_ANGLE)) * MAP_TILT];
  const points = (path, [dx, dy]) => [...path.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map(m => project([+m[1] + dx, +m[2] + dy]));
  const blocks = mapData.municipalities.map(m => {
    const shift = REGIONS[m.region].shift;
    return { name: m.name, region: m.region, points: points(m.path, shift), label: project([m.label[0] + shift[0], m.label[1] + shift[1]]) };
  });
  const xs = blocks.flatMap(b => b.points.map(p => p[0])), ys = blocks.flatMap(b => b.points.map(p => p[1]));
  const left = Math.min(...xs), top = Math.min(...ys);
  const move = p => [p[0] - left, p[1] - top];
  for (const b of blocks) {
    b.points = b.points.map(move);
    b.label = move(b.label);
    const next = i => b.points[(i + 1) % b.points.length];
    const turn = Math.sign(b.points.reduce((sum, p, i) => sum + p[0] * next(i)[1] - next(i)[0] * p[1], 0));
    // Alleen wanden die naar de kijker wijzen, in drie tinten naar hun richting.
    b.walls = [[], [], []];
    b.points.forEach((p, i) => {
      const q = next(i), nx = (q[1] - p[1]) * turn, ny = (p[0] - q[0]) * turn;
      if (ny <= 0) return;
      const slant = nx / Math.hypot(nx, ny);
      b.walls[slant < -0.35 ? 0 : slant < 0.45 ? 1 : 2].push(p[0] < q[0] ? [p, q] : [q, p]);
    });
  }
  // Van achter naar voren tekenen: per verticale lijn kijken welke gemeente achter welke ligt.
  const behind = blocks.map(() => blocks.map(() => 0));
  for (let x = 2; x < Math.max(...xs) - left; x += 5) {
    const cuts = blocks.map((b, k) => {
      const hits = b.points.flatMap((p, i) => {
        const q = b.points[(i + 1) % b.points.length];
        return (p[0] <= x) === (q[0] <= x) ? [] : [p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0])];
      });
      return { k, y: hits.reduce((s, v) => s + v, 0) / hits.length, n: hits.length };
    }).filter(c => c.n);
    for (const a of cuts) for (const b of cuts) if (a.y < b.y) behind[a.k][b.k]++;
  }
  const rest = new Set(blocks.keys()), order = [];
  while (rest.size) {
    const blocked = k => [...rest].reduce((sum, j) => sum + Math.max(0, behind[j][k] - behind[k][j]), 0);
    const first = [...rest].reduce((a, b) => (blocked(b) < blocked(a) ? b : a));
    rest.delete(first);
    order.push(blocks[first]);
  }
  const line = list => `M${list.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}Z`;
  order.forEach(b => {
    b.top = line(b.points);
    // De vaste stukken van elke wand liggen klaar; tijdens het groeien veranderen alleen de twee bovenste punten.
    b.wallParts = b.walls.map(wall => wall.map(([p, q]) => [`M${p[0].toFixed(1)} `, p[1], `L${q[0].toFixed(1)} `, q[1], `V${q[1].toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}Z`]));
  });
  const ground = mapData.regions.map(region => line(points(region.path, REGIONS[region.name].shift).map(move)));
  const pins = (mapData.places || []).map(place => {
    const block = order.find(b => b.name === place.municipality), shift = REGIONS[block.region].shift;
    return { ...place, base: move(project([place.at[0] + shift[0], place.at[1] + shift[1]])) };
  });
  return (mapShape = { order, ground, pins, width: Math.max(...xs) - left, height: Math.max(...ys) - top });
}

// Zet elk cijfer midden op het deel van het blok dat niet achter een ander blok schuilgaat.
function placeLabels(heights) {
  const { order } = mapGeometry();
  const inside = (list, x, y) => {
    let hit = false;
    for (let i = 0, j = list.length - 1; i < list.length; j = i++) {
      const [ax, ay] = list[i], [bx, by] = list[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit;
    }
    return hit;
  };
  const boxes = order.map(b => {
    const xs = b.points.map(p => p[0]), ys = b.points.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });
  order.forEach((b, k) => {
    const h = heights[b.name], [x0, y0, x1, y1] = boxes[k], free = [], taken = [];
    for (let x = x0 - 5; x <= x1 + 5; x += 5) for (let y = y0 - 5; y <= y1 + 5; y += 5) {
      let open = inside(b.points, x, y);
      for (let c = k + 1; open && c < order.length; c++) {
        const tall = heights[order[c].name], [cx0, cy0, cx1, cy1] = boxes[c], sy = y - h;
        if (x < cx0 || x > cx1 || sy < cy0 - tall || sy > cy1) continue;
        for (let up = 0; open && up <= tall; up += 5) if (inside(order[c].points, x, sy + up)) open = false;
        if (open && inside(order[c].points, x, sy + tall)) open = false;
      }
      (open ? free : taken).push([x, y]);
    }
    let best = -1;
    for (const [x, y] of free) {
      let room = Infinity;
      for (const [ox, oy] of taken) room = Math.min(room, ((x - ox) / 1.5) ** 2 + (y - oy) ** 2);
      if (room > best) { best = room; b.label = [x, y]; }
    }
    b.tight = best < 40; // bijna helemaal verborgen: geen plek voor een cijfer
  });
}

const mapPins = () => mapGeometry().pins.filter(p => !mapRegion || mapGeometry().order.find(b => b.name === p.municipality).region === mapRegion);

// Zoekt voor elke plaatsnaam een plek dicht bij de pin, zonder over andere namen of pins te vallen.
function placeNames(heights, size, k) {
  const { width } = mapGeometry(), pins = mapPins(), u = mapUnit;
  const [vx, vy, vw, vh] = mapView;
  const ruler = document.createElement('canvas').getContext('2d');
  ruler.font = `700 ${size * 8}px ${getComputedStyle(document.body).fontFamily}`;
  const high = size * 1.05;
  const cover = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const box = (x, y, w, h) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
  const fixed = pins.map(p => { const x = p.base[0], y = p.base[1] - heights[p.municipality]; return [x - k, y - 18 * k, x + 12 * k, y]; });
  if (!mapRegion) for (const { label: [side, y] } of Object.values(REGIONS).filter(region => region.label)) {
    fixed.push(side === 'end' ? [width - 175, y - 16, width + 5, y + 24] : [-5, y - 16, 205, y + 24]);
  }
  for (const p of pins) {
    const w = ruler.measureText(p.name).width / 8 + 5 * u, x = p.base[0], y = p.base[1] - heights[p.municipality];
    p.options = [[x + w / 2 + 12 * k, y - 13 * k, 0], [x - w / 2 - 2 * k, y - 10 * k, 0], [x + 5 * k, y + high / 2 + u, 1], [x + 5 * k, y - 18 * k - high / 2, 1]];
    for (let away = 8; away <= 72; away += 8) for (let turn = 0; turn < 16; turn++) {
      const angle = turn * Math.PI / 8;
      p.options.push([x + Math.cos(angle) * (w / 2 + (6 + away) * u), y - 9 * k + Math.sin(angle) * (high / 2 + (8 + away) * u), 8 + away * 1.6]);
    }
    p.options = p.options.map(([ox, oy, cost]) => {
      const at = box(ox, oy, w, high);
      const out = (Math.max(0, vx + 2 - at[0]) + Math.max(0, at[2] - vx - vw + 2) + Math.max(0, vy + 4 - at[1]) + Math.max(0, at[3] - vy - vh + 4)) / u;
      return { x: ox, y: oy, at, cost: cost + out * 60 + fixed.reduce((sum, f) => sum + cover(at, f), 0) * 3 / u / u };
    });
    p.spot = null;
  }
  for (let round = 0; round < 6; round++) for (const p of pins) {
    let best = Infinity;
    for (const option of p.options) {
      let cost = option.cost;
      for (const other of pins) if (other !== p && other.spot && cost < best) cost += cover(option.at, other.spot.at) * 3 / u / u;
      if (cost < best) { best = cost; p.spot = option; }
    }
  }
  for (const p of pins) {
    const h = heights[p.municipality];
    p.dx = p.spot.x - p.base[0];
    p.dy = p.spot.y - p.base[1] + h;
    p.far = p.spot !== p.options[0] && p.options.indexOf(p.spot) > 3;
  }
}

function setMapHeights(heights) {
  mapHeights = heights;
  const svg = document.getElementById('mapSvg');
  for (const b of mapGeometry().order) {
    const h = heights[b.name];
    const group = svg.querySelector(`g[data-block="${b.name}"]`);
    group.querySelectorAll('.wall').forEach((wall, i) => {
      let d = '';
      for (const [start, y1, middle, y2, end] of b.wallParts[i]) d += start + Math.round((y1 - h) * 10) / 10 + middle + Math.round((y2 - h) * 10) / 10 + end;
      wall.setAttribute('d', d);
    });
    group.querySelector('.top').setAttribute('transform', `translate(0 ${-h})`);
    svg.querySelector(`g[data-label="${b.name}"]`).setAttribute('transform', `translate(${b.label[0]} ${b.label[1] - h})`);
    if (b.tight) svg.querySelector(`g[data-label="${b.name}"] text[data-empty]`)?.remove();
  }
  for (const pin of svg.querySelectorAll('g[data-pin]')) {
    const p = mapGeometry().pins[pin.dataset.pin];
    pin.setAttribute('transform', `translate(${p.base[0].toFixed(1)} ${(p.base[1] - heights[p.municipality]).toFixed(1)})`);
  }
}

// De blokken groeien naar hun nieuwe hoogte, van achter naar voren.
function growMap(goal) {
  cancelAnimationFrame(mapFrame);
  const names = mapGeometry().order.map(b => b.name);
  const visible = !document.getElementById('panel-map').classList.contains('hidden');
  const from = mapHeights || Object.fromEntries(names.map(n => [n, 0]));
  if (!visible) return setMapHeights(Object.fromEntries(names.map(n => [n, 0])));
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || names.every(n => from[n] === goal[n])) return setMapHeights(goal);
  const start = performance.now();
  const step = now => {
    let busy = false;
    setMapHeights(Object.fromEntries(names.map((n, i) => {
      const time = Math.min(1, Math.max(0, (now - start - i * 14) / 750));
      if (time < 1) busy = true;
      return [n, time < 1 ? from[n] + (goal[n] - from[n]) * (1 - (1 - time) ** 3) : goal[n]];
    })));
    if (busy) mapFrame = requestAnimationFrame(step);
  };
  setMapHeights(from);
  mapFrame = requestAnimationFrame(step);
}

function renderMap() {
  if (!mapData) {
    document.getElementById('mapEmpty').textContent = 'De kaart kon niet worden geladen.';
    return;
  }
  const showPins = mapChoice('mapText') === 'places';
  if (!showPins && mapPlace) mapPlace = mapSelected = null; // zonder vlaggetjes ook geen venstertje erbij
  const list = municipalityTotals();
  const max = Math.max(1, ...list.map(m => m.streams));
  const share = m => m.streams / max;

  document.getElementById('mapScale').style.background = `linear-gradient(to right, ${[0, .25, .5, .75, 1].map(s => css(heatColor('grey', s))).join(',')})`;
  document.getElementById('mapMin').textContent = 'Kleursterkte: weinig';
  document.getElementById('mapMax').textContent = `${formatCount(max)} streams`;

  const svg = document.getElementById('mapSvg');
  const shape = mapGeometry();
  const phone = matchMedia('(max-width: 639px)').matches;
  const picked = list.find(m => m.name === mapSelected);
  const regions = mapData.regions.map(region => {
    const inside = list.filter(m => m.region === region.name);
    return { ...region, count: inside.reduce((s, m) => s + m.count, 0), streams: inside.reduce((s, m) => s + m.streams, 0) };
  });
  const fill = m => (m.count ? heatColor(m.region, share(m)) : emptyColor(m.region));
  const byName = new Map(list.map(m => [m.name, m]));
  const shade = (color, k) => css(color.map(v => Math.round(v * k)));
  const goal = Object.fromEntries(list.map(m => [m.name, m.count ? MAP_LOW + 5 + share(m) * MAP_TALL : MAP_LOW]));
  mapView = regionView(goal);
  // Ingezoomd is er ruimte voor iets grotere tekst.
  mapUnit = mapView[2] / (shape.width + 16) * (mapRegion ? (phone ? 1.4 : 1.15) : 1);
  const u = mapUnit, big = (phone ? 18 : 13.5) * u;
  const nameSize = (phone ? 14.5 : 12) * u, flag = (phone ? 1.15 : 1) * u;
  const pins = mapPins(), outside = name => mapRegion && name !== mapRegion;
  // Plekken zoeken voor cijfers en namen is rekenwerk; alleen opnieuw als er iets aan de maten verandert.
  const heightsKey = JSON.stringify(goal), namesKey = JSON.stringify([goal, nameSize, flag, mapRegion]);
  if (heightsKey !== placedLabels) placeLabels(goal);
  if (showPins && namesKey !== placedNames) placeNames(goal, nameSize, flag);
  placedLabels = heightsKey;
  if (showPins) placedNames = namesKey;
  const pinColor = isDark() ? '#ffffff' : '#111827', pinEdge = isDark() ? '#111827' : '#ffffff';
  svg.innerHTML = `
    <defs><filter id="mapBlur" x="-10%" y="-10%" width="120%" height="125%"><feGaussianBlur stdDeviation="9" /></filter></defs>
    <g filter="url(#mapBlur)" opacity="${isDark() ? 0.75 : 0.3}" transform="translate(10 20)" fill="#000">${shape.ground.map((d, i) => (outside(mapData.regions[i].name) ? '' : `<path d="${d}" />`)).join('')}</g>
    ${shape.order.map(b => {
      const m = byName.get(b.name), color = fill(m), chosen = m === picked;
      return `
    <g data-block="${m.name}" class="map-block" style="${outside(m.region) ? 'opacity:.13;pointer-events:none' : 'cursor:pointer'}">
      <title>${m.name}: ${formatCount(m.streams)} streams, ${m.count} ${m.count === 1 ? 'deelnemer' : 'deelnemers'}</title>
      ${[0.8, 0.66, 0.52].map(k => `<path class="wall" data-name="${m.name}" fill="${shade(color, k)}" stroke="${shade(color, k)}" stroke-width="0.6" stroke-linejoin="round" />`).join('')}
      <path class="top" data-name="${m.name}" d="${b.top}" fill="${css(color)}" stroke="${chosen ? theme().text : isDark() ? 'rgba(255,255,255,.45)' : '#ffffff'}" stroke-width="${(chosen ? 4 : 1.2) * (mapRegion ? 0.6 : 1)}" stroke-linejoin="round" />
    </g>`;
    }).join('')}
    ${mapRegion ? '' : regions.map(region => {
      const [side, y] = REGIONS[region.name].label, end = side === 'end';
      const x = end ? shape.width + 2 : -2, size = phone ? 17 : 14, dy = phone ? 20 : 18;
      const stats = `${shortCount(region.streams)} · ${region.count} deelnemers`, color = REGIONS[region.name].tints[isDark() ? 1 : 3];
      const glass = x + (end ? -1 : 1) * (textWidth(stats, 400, size) + 14);
      return `<g data-region="${region.name}" class="map-region" tabindex="0" role="button" aria-label="${region.name} ${stats}, inzoomen" style="cursor:pointer">
        <title>Inzoomen op ${region.name}</title>
        <rect x="${end ? x - 180 : x - 4}" y="${y - 20}" width="184" height="${dy + 28}" fill="transparent" />
        <text x="${x}" y="${y}" text-anchor="${side}" fill="${theme().text}"><tspan font-size="19" font-weight="800" fill="${color}">${region.name}</tspan> <tspan x="${x}" dy="${dy}" font-size="${size}">${stats}</tspan></text>
        <circle cx="${glass.toFixed(1)}" cy="${y + dy - 5}" r="9" class="fill-surface" />
        <path transform="translate(${glass.toFixed(1)} ${y + dy - 5})" d="M3.4 3.4L7 7M4.8 0A4.8 4.8 0 1 1 -4.8 0A4.8 4.8 0 1 1 4.8 0M-2.2 0H2.2M0 -2.2V2.2" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />
      </g>`;
    }).join('')}
    ${shape.order.map(b => {
      const m = byName.get(b.name);
      if (showPins || outside(m.region)) return `<g data-label="${m.name}"></g>`;
      return `<g data-label="${m.name}" style="pointer-events:none" text-anchor="middle" fill="${inkOn(fill(m))}">${!m.count ? (phone ? '' : `<text data-empty y="${4 * u}" font-size="${12 * u}">0</text>`)
        : phone ? `<text y="${7 * u}" font-size="${big}" font-weight="800">${shortCount(m.streams)}</text>`
        : `<text y="0" font-size="${big}" font-weight="800">${shortCount(m.streams)}</text><text y="${12 * u}" font-size="${11 * u}">${m.count} dln</text>`}</g>`;
    }).join('')}
    ${!showPins ? '' : pins.map(p => (p.far ? `<g data-pin="${shape.pins.indexOf(p)}"><path d="M0 0L${p.dx.toFixed(1)} ${p.dy.toFixed(1)}" stroke="${pinColor}" stroke-width="${u}" opacity="0.6" /></g>` : '')).join('')}
    ${!showPins ? '' : pins.map(p => `
    <g data-pin="${shape.pins.indexOf(p)}" data-place="${p.name}" class="map-flag" tabindex="0" role="button" aria-label="${p.name}: toon de inzendingen" style="cursor:pointer">
      <title>${p.name}: ${artists.filter(a => a.city === p.name).map(a => a.artist).join(', ')}</title>
      <circle cx="${5 * flag}" cy="${-10 * flag}" r="${(phone ? 20 : 14) * u}" fill="transparent" />
      <g transform="scale(${(flag * (p.name === mapPlace ? 1.35 : 1)).toFixed(3)})" stroke-linecap="round" stroke-linejoin="round">
        <path d="M0 0V-17M0 -16.5C3 -18 6 -15 10 -16.5V-10.5C6 -9 3 -12 0 -10.5Z" fill="none" stroke="${pinEdge}" stroke-width="2.4" />
        <path d="M0 -16.5C3 -18 6 -15 10 -16.5V-10.5C6 -9 3 -12 0 -10.5Z" fill="${p.name === mapPlace ? '#dc2626' : pinColor}" />
        <path d="M0 0V-17" stroke="${pinColor}" stroke-width="1" />
      </g>
      <text x="${p.dx.toFixed(1)}" y="${(p.dy + nameSize * 0.36).toFixed(1)}" text-anchor="middle" font-size="${nameSize}" font-weight="700" fill="${pinColor}" stroke="${pinEdge}" stroke-width="${3 * u}" stroke-linejoin="round" paint-order="stroke">${p.name}</text>
    </g>`).join('')}`;
  showView(mapView);
  growMap(goal);
  const zoomed = regions.find(region => region.name === mapRegion), zoomBar = document.getElementById('mapZoom');
  zoomBar.classList.toggle('hidden', !zoomed);
  zoomBar.classList.toggle('flex', !!zoomed);
  document.getElementById('mapZoomText').innerHTML = zoomed ? `<strong>${zoomed.name}</strong> <span class="text-slate-600">· ${formatCount(zoomed.streams)} streams · ${zoomed.count} deelnemers</span>` : '';
  // Vlaggetjes staan soms dicht bij elkaar: neem het dichtstbijzijnde.
  // Telefoons verschuiven een tik soms naar een element ernaast; gebruik het punt dat echt is aangeraakt.
  let touched = null;
  svg.onpointerdown = e => { touched = [e.clientX, e.clientY]; };
  const flagAt = e => {
    const [x, y] = touched || [e.clientX, e.clientY], target = document.elementFromPoint(x, y) || e.target;
    const own = target.closest('g[data-place]');
    if (!own || target.tagName === 'text') return own?.dataset.place;
    const point = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
    const away = p => Math.hypot(p.base[0] + 5 * flag - point.x, p.base[1] - goal[p.municipality] - 13.5 * flag - point.y);
    return pins.reduce((a, b) => (away(b) < away(a) ? b : a)).name;
  };
  svg.onclick = e => {
    const place = flagAt(e), region = e.target.closest('g[data-region]')?.dataset.region;
    if (region) zoomRegion(region);
    else if (place) selectPlace(place);
    else if (e.target.dataset.name) selectMunicipality(e.target.dataset.name);
    else if (mapSelected) closePlace();
  };
  svg.onkeydown = e => {
    const place = e.target.closest('g[data-place]')?.dataset.place, region = e.target.closest('g[data-region]')?.dataset.region;
    if ((!place && !region) || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (region) return zoomRegion(region, true);
    selectPlace(place, true);
  };
  renderPlace(goal);

  const sorted = [...list].sort((x, y) => x.name.localeCompare(y.name, 'nl'));
  const table = sorted.filter(m => m.count);
  // Balkje in de regiokleur achter elke rij, naar het aantal streams.
  const bar = m => `${REGIONS[m.region].tints[2]}${isDark() ? '4d' : '38'}`;
  const empty = sorted.filter(m => !m.count).map(m => m.name);
  document.getElementById('mapEmpty').textContent = empty.length ? `Gemeenten zonder inzending: ${new Intl.ListFormat('nl').format(empty)}.` : '';
  document.getElementById('mapTable').innerHTML = table.map(m => `
    <tr class="border-b last:border-b-0 border-slate-100 ${m.name === mapSelected ? 'bg-slate-100 font-semibold' : ''}" style="background-image:linear-gradient(${bar(m)},${bar(m)});background-size:${(share(m) * 100).toFixed(1)}% 100%;background-repeat:no-repeat">
      <td class="py-1.5 pl-4 pr-2"><button data-name="${m.name}" onclick="selectMunicipality(this.dataset.name, event.detail === 0)" class="text-left hover:underline">${m.name}</button></td>
      <td class="py-1.5 pr-2 text-slate-600 hidden sm:table-cell"><span class="inline-block w-2.5 h-2.5 rounded-full mr-2" style="background:${REGIONS[m.region].tints[2]}"></span>${m.region}</td>
      <td class="py-1.5 pr-3 text-right tabular-nums">${m.count}</td>
      <td class="py-1.5 pr-4 text-right tabular-nums">${formatCount(m.streams)}</td>
    </tr>`).join('');

  const names = new Set(list.map(m => m.name));
  const unplaced = artists.filter(a => !names.has(a.municipality));
  const note = document.getElementById('mapUnplaced');
  note.classList.toggle('hidden', unplaced.length === 0);
  note.textContent = `Niet op de kaart, omdat de gemeente onbekend is: ${unplaced.map(a => `${a.artist} (${a.city})`).join(', ')}.`;
}

function renderChartPicker() {
  document.getElementById('chartPicker').innerHTML = artists.map(a => `
    <label class="flex gap-2"><input type="checkbox" value="${a.number}" onchange="toggleChosen(this)" /> <span>${a.artist} – ${a.title}</span></label>`).join('');
}

function toggleChosen(box) {
  if (box.checked && chosen.size >= MAX_LINES) {
    box.checked = false;
    return;
  }
  if (box.checked) chosen.add(Number(box.value));
  else chosen.delete(Number(box.value));
  renderStreamsChart();
}

// Op de pagina van één deelnemer: het nummer van die deelnemer, anders null.
const ARTIST = Number(document.documentElement.dataset.artist) || null;
const HASHES = { standings: 'tussenstand', overview: 'deelnemers', streams: 'tracker', map: 'kaart', releases: 'kalender', sources: 'bronnen', privacy: 'privacy' };
const artistPage = a => `deelnemer/${a.slug}/`;

function openFromHash() {
  const hash = { '#heatmap': '#kaart', '#releasekalender': '#kalender' }[location.hash] ?? location.hash; // oude namen, voor links die al gedeeld zijn
  const name = Object.keys(HASHES).find(key => `#${HASHES[key]}` === hash);
  if (name) showTab(name);
  if (name === 'privacy') scrollTo(0, 0); // de link staat onderaan de pagina
}

// Tabbladen zijn geen losse pagina's; tel een klik erop apart mee in de statistieken.
function countTab(name) {
  window.goatcounter?.count?.({ path: `tabblad-${HASHES[name]}`, title: `Tabblad ${HASHES[name]}`, event: true });
}

function showTab(name) {
  if (ARTIST) {
    location.href = name === 'standings' ? './' : `./#${HASHES[name]}`;
    return;
  }
  history.replaceState(history.state, '', name === 'standings' ? location.pathname : `#${HASHES[name]}`);
  document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
  document.getElementById('panel-' + name).classList.remove('hidden');
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.remove('bg-red-700', 'text-white');
    b.classList.add('text-slate-700', 'hover:bg-slate-100');
  });
  const active = document.getElementById('tab-' + name);
  active.classList.add('bg-red-700', 'text-white');
  active.classList.remove('text-slate-700', 'hover:bg-slate-100');
  active.parentElement.scrollLeft = active.offsetLeft - active.parentElement.offsetLeft - 16; // op een telefoon past niet alles naast elkaar
  activeTab = name;
  drawTab(name);
}

// Het veld bevat een video-ID, maar een hele YouTube-link werkt ook.
const youtubeUrl = a => /^https:\/\//.test(a.youtubeVideoId) ? a.youtubeVideoId : `https://www.youtube.com/watch?v=${a.youtubeVideoId}`;

// Overal het vierkante Spotify-hoesje (veld thumbnail), anders het beeld van de YouTube-video.
// Laadt er niets, dan een muzieknoot.
const youtubeId = a => /(?:^|[/=])([\w-]{11})(?:[?&]|$)/.exec(a.youtubeVideoId || '')?.[1];
const imageUrl = a => a.thumbnail || (youtubeId(a) ? `https://i.ytimg.com/vi/${youtubeId(a)}/mqdefault.jpg` : null);
// Kleine plaatjes in de ranglijst: Spotify heeft ook een versie van 64 pixels, vijftien keer zo licht.
const smallImageUrl = a => imageUrl(a)?.replace('ab67616d00001e02', 'ab67616d00004851');
const thumbnail = a => `
  <div class="relative shrink-0 w-full aspect-square md:w-36 md:h-36 md:rounded-lg overflow-hidden bg-slate-200 flex items-center justify-center text-2xl text-slate-500">
    <span aria-hidden="true">♪</span>
    ${imageUrl(a) ? `<img src="${imageUrl(a)}" alt="" loading="lazy" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover" />` : ''}
    ${a.replacedArtist ? '<span class="absolute left-1.5 top-1.5 text-xs font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded">Vervanger</span>' : ''}
  </div>`;

const SOURCES = {
  youtube: { name: 'YouTube', color: 'text-danger', icon: '<circle cx="12" cy="12" r="10.5" fill="currentColor" /><rect x="5.2" y="7.3" width="13.6" height="9.4" rx="2.8" class="fill-surface" /><path d="M10.4 9.6v4.8l4.1-2.4z" fill="currentColor" />' },
  spotify: { name: 'Spotify', color: 'text-green-800', icon: '<circle cx="12" cy="12" r="10.5" fill="currentColor" /><g class="stroke-surface" fill="none" stroke-linecap="round"><path stroke-width="2" d="M6.3 9.1c3.9-1.2 8.2-.8 11.6 1.1" /><path stroke-width="1.7" d="M6.9 12.4c3.3-.9 6.8-.5 9.7 1.1" /><path stroke-width="1.4" d="M7.5 15.5c2.7-.7 5.4-.4 7.7.9" /></g>' }
};
function listenLink(a, source, size) {
  const { name, color, icon } = SOURCES[source];
  const svg = `<svg viewBox="0 0 24 24" class="block ${size}" aria-hidden="true">${icon}</svg>`;
  return available(a, source)
    ? `<a href="${source === 'youtube' ? youtubeUrl(a) : a.spotifyUrl}" target="_blank" rel="noopener" aria-label="${a.title} van ${a.artist} op ${name}" title="Open in ${name}" class="block p-2 -m-2 ${color} transition-opacity hover:opacity-70">${svg}</a>`
    : `<span role="img" aria-label="Niet op ${name}" title="Niet op ${name}" class="block text-slate-500 opacity-30">${svg}</span>`;
}

function renderOverview() {
  // Zelfde positie als in de tussenstand van alle 60 op totaal.
  const positions = ranks(artists.map(standing), r => currentValue(r, 'total'));
  // Op een telefoon twee naast elkaar, met de labels op de hoes; daarboven de hoes rechts van de tekst.
  const labels = a => `
    <span class="text-xs font-bold bg-slate-100 text-slate-700 px-2 max-md:px-1.5 py-0.5 rounded">#${a.number}</span>
    <span class="text-xs font-bold bg-surface md:bg-transparent text-slate-900 ring-1 ring-inset ring-slate-300 px-2 max-md:px-1.5 py-0.5 rounded" title="Positie in de tussenstand van alle 60, op totaal aantal streams">Positie ${positions.get(a.number) ?? '–'}</span>
    ${finalBadge(a)}`;
  const card = a => `
    <div class="bg-surface/50 rounded-xl max-md:overflow-hidden md:p-4 shadow-sm border border-slate-200 flex flex-col-reverse justify-end md:flex-row md:justify-between md:gap-3">
      <div class="min-w-0 flex-1 p-2.5 pt-2 md:p-0 md:min-h-36 flex flex-col justify-between gap-1">
        <div>
          <div class="hidden md:flex flex-wrap gap-1">${labels(a)}</div>
          <h3 class="font-bold leading-tight text-slate-900 max-[359px]:text-sm max-[359px]:leading-tight md:mt-1 line-clamp-2 break-words"><a href="${artistPage(a)}" class="hover:underline">${a.artist}</a></h3>
          <p class="text-sm leading-tight text-slate-700 mt-0.5 line-clamp-2">${a.title}</p>
          <p class="hidden md:block text-xs text-slate-500 mt-0.5">${a.city} · ${a.region}</p>
        </div>
        <div class="flex items-center justify-between md:justify-start gap-2">
          <span class="md:hidden min-w-0 text-xs leading-tight text-slate-500">${a.city}</span>
          <div class="shrink-0 flex gap-x-3 md:gap-x-4">
            ${listenLink(a, 'youtube', 'w-6 h-6')}
            ${listenLink(a, 'spotify', 'w-6 h-6')}
          </div>
        </div>
      </div>
      <a href="${artistPage(a)}" aria-label="Pagina van ${a.artist}${a.replacedArtist ? ' (Vervanger)' : ''}" class="relative shrink-0">${thumbnail(a)}<span class="md:hidden absolute inset-x-1.5 bottom-1.5 flex flex-wrap gap-1">${labels(a)}</span></a>
    </div>
  `;
  // Zodra de finalisten bekend zijn, staan die bovenaan in een eigen groep.
  const known = finalistsKnown();
  const sections = [
    ...(known ? [['Finalisten', EVENTS[3], artists.filter(a => a.finalist === true)]] : []),
    ...[1, 2, 3].map(n => [`${known ? 'Overige deelnemers halve' : 'Halve'} finale ${n}`, EVENTS[n - 1], artists.filter(a => a.semiFinal === n && !(known && a.finalist === true))])
  ];
  document.getElementById('overviewList').innerHTML = sections.map(([title, event, list]) => `
    <section>
      <div class="mb-4 flex flex-wrap items-baseline gap-x-3 border-b-2 border-red-700 pb-1.5">
        <h2 class="text-lg font-bold">${title}</h2><span class="text-xs text-slate-600">${weekDay(event.start.slice(0, 10))}</span>
      </div>
      <div class="grid grid-cols-2 min-[540px]:grid-cols-3 md:grid-cols-2 min-[1150px]:grid-cols-3 gap-2.5 md:gap-4">${list.map(card).join('')}</div>
    </section>`).join('');
}

function renderSources() {
  document.getElementById('sourcesTable').innerHTML = artists.map(a => `
    <tr class="border-b border-slate-100">
      <td class="py-2 pr-3 font-medium">${a.number}</td>
      <td class="py-2 pr-3">${a.artist}</td>
      <td class="py-2 pr-3 text-slate-600">${a.title}</td>
      <td class="py-2 pr-3 font-mono text-xs">${a.youtubeVideoId || '-'}</td>
      <td class="py-2 pr-3 font-mono text-xs">${/\/track\/(\w{22})/.exec(a.spotifyUrl)?.[1] || '-'}</td>
      <td class="py-2">${(a.myStreamCountUrl || '').startsWith('https://') ? `<a href="${a.myStreamCountUrl}" target="_blank" class="text-green-800 underline text-xs">Open tracker</a>` : '<span class="text-xs text-slate-400">Niet beschikbaar</span>'}</td>
    </tr>
  `).join('');
}

// De grafiekcode is groot en wordt pas geladen als iemand het verloop bekijkt.
let chartCode = null;
const loadChartCode = () => chartCode ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = 'assets/chart.min.js';
  script.onload = resolve;
  script.onerror = () => { chartCode = null; reject(new Error('Grafiekcode niet geladen')); };
  document.head.append(script);
});

// Echte stand van een nummer op een dag, of null als die er (nog) niet is.
function pointFor(r, metric, date) {
  const at = source => r[source].list.filter(x => x.date <= date).at(-1)?.value ?? null;
  if (metric !== 'total') return r[metric].list.find(x => x.date === date)?.value ?? null;
  const values = ['youtube', 'spotify'].filter(s => r[s].available).map(at);
  return values.length && !values.includes(null) ? values.reduce((x, y) => x + y, 0) : null;
}

let chartMetric = 'total';
function pickMetric(metric) {
  chartMetric = metric;
  document.querySelectorAll('[data-metric]').forEach(b => b.setAttribute('aria-pressed', b.dataset.metric === metric));
  renderStreamsChart();
}

async function renderStreamsChart() {
  const note = document.getElementById('streamsEmptyNote');
  try {
    await loadChartCode();
  } catch (e) {
    note.textContent = 'De grafiek kon niet worden geladen. Ververs de pagina.';
    note.classList.remove('hidden');
    return;
  }
  const metric = chartMetric;
  const preset = document.getElementById('presetSelect').value;
  document.getElementById('chartPicker').classList.toggle('hidden', preset !== 'own');
  let rows = artists.map(standing);
  if (preset === 'own') {
    rows = rows.filter(r => chosen.has(r.artist.number));
  } else {
    if (finalistsKnown()) rows = rows.filter(r => r.artist.finalist === true);
    rows = rows.filter(r => currentValue(r, metric) !== null && !(metric === 'total' && r.provisional && !(r.youtube.last && r.spotify.last)))
      .sort((x, y) => currentValue(y, metric) - currentValue(x, metric)).slice(0, 10);
  }

  const pointOn = (r, date) => pointFor(r, metric, date);
  const enough = count => count >= Math.max(1, rows.length / 2);
  const measured = [...new Set(snapshots.map(s => s.date))].sort()
    .filter(d => rows.some(r => pointOn(r, d) !== null));
  // De lijnen beginnen op de eerste dag waarop minstens de helft van de nummers een cijfer heeft.
  const dates = measured.slice(measured.findIndex(d => enough(rows.filter(r => pointOn(r, d) !== null).length)));
  const lines = dates.length > 1 && enough(rows.filter(r => dates.filter(d => pointOn(r, d) !== null).length > 1).length);

  note.textContent = 'Voor deze keuze zijn nog geen cijfers.';
  note.classList.toggle('hidden', measured.length > 0);
  document.getElementById('streamsLayout').classList.toggle('lg:grid-cols-3', lines);
  document.getElementById('chartBox').classList.toggle('hidden', !lines);
  document.getElementById('streamsTitle').textContent = lines || !measured.length ? 'Verloop per dag' : `Stand op ${longDay(measured.at(-1))}`;
  document.getElementById('streamsHint').textContent = lines
    ? 'Wijs een nummer aan of tik erop om de lijn uit te lichten.'
    : 'Zodra er van meer dagen cijfers zijn, verschijnt hier de grafiek met het verloop.';

  if (streamsChart) streamsChart.destroy();
  streamsChart = null;
  renderStreamsList(rows, metric, lines);
  if (lines) streamsChart = drawLines('streamsChart', rows, dates, pointOn);
}

const longDay = d => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d));
const shortDay = d => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d));
const lineColor = idx => theme().lines[idx % theme().lines.length];
const lineDash = idx => DASHES[Math.floor(idx / theme().lines.length)];

// Ranglijst onder of naast de grafiek; met lijnen is dit ook de legenda.
function renderStreamsList(rows, metric, lines) {
  const list = rows.map((r, idx) => ({ r, idx, value: currentValue(r, metric) }))
    .filter(x => x.value !== null).sort((x, y) => y.value - x.value);
  const max = list[0]?.value || 1;
  document.getElementById('streamsList').classList.toggle('-mx-2', lines); // de lijst lijnt uit met de rest van het blok
  document.getElementById('streamsList').innerHTML = list.map(({ r, idx, value }, place) => {
    const a = r.artist;
    const image = `
      <span class="relative shrink-0 ${lines ? 'w-8 h-8' : 'w-11 h-11'} rounded-md overflow-hidden bg-slate-200">
        ${imageUrl(a) ? `<img src="${smallImageUrl(a)}" alt="" loading="lazy" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover" />` : ''}
      </span>`;
    if (lines) return `
      <li><button type="button" data-line="${idx}" aria-pressed="false" class="w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 aria-pressed:bg-slate-100">
        <svg viewBox="0 0 20 4" class="shrink-0 w-5 h-1" aria-hidden="true"><line x1="1" y1="2" x2="19" y2="2" stroke="${lineColor(idx)}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${lineDash(idx).map(n => n * 0.8).join(' ')}" /></svg>
        ${image}
        <span class="flex-1 min-w-0"><span class="block font-semibold truncate">${a.artist}</span><span class="block text-xs text-slate-500 truncate">${a.title}</span></span>
        <span class="font-semibold tabular-nums">${formatCount(value)}</span>
      </button></li>`;
    return `
      <li class="flex items-center gap-3 py-2">
        <span class="w-5 shrink-0 text-right font-bold text-slate-500 tabular-nums">${place + 1}</span>
        ${image}
        <div class="flex-1 min-w-0">
          <div class="flex items-baseline justify-between gap-3">
            <span class="min-w-0 truncate text-sm"><span class="font-semibold">${a.artist}</span> <span class="text-slate-500">${a.title}</span></span>
            <span class="text-sm font-bold tabular-nums">${formatCount(value)}</span>
          </div>
          <div class="mt-1.5 h-2.5 rounded-full bg-slate-100"><div class="bar h-full rounded-full bg-gradient-to-r from-red-700 to-yellow-500" style="width:${Math.max(1, value / max * 100)}%"></div></div>
        </div>
      </li>`;
  }).join('');

  let fixed = null;
  document.querySelectorAll('#streamsList [data-line]').forEach(button => {
    const idx = Number(button.dataset.line);
    button.onmouseenter = button.onfocus = () => highlightLine(idx);
    button.onmouseleave = button.onblur = () => highlightLine(fixed);
    button.onclick = () => {
      fixed = fixed === idx ? null : idx;
      document.querySelectorAll('#streamsList [data-line]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.line) === fixed)));
      highlightLine(fixed);
    };
  });
}

// Eén lijn uitlichten: de rest wordt lichter, de gekozen lijn dikker met een zachte vulling eronder.
function highlightLine(active) {
  if (!streamsChart) return;
  streamsChart.data.datasets.forEach((d, idx) => {
    const on = active === null || idx === active;
    d.borderColor = d.pointBackgroundColor = on ? lineColor(idx) : `${lineColor(idx)}2e`;
    d.borderWidth = idx === active ? 4 : 2.5;
    d.fill = idx === active ? 'start' : false;
    d.order = idx === active ? -1 : 0;
  });
  streamsChart.update('none');
}

function drawLines(canvas, rows, dates, pointOn) {
  const { surface, muted, grid, text } = theme();
  const datasets = rows.map((r, idx) => {
    const data = dates.map(d => pointOn(r, d));
    const last = data.findLastIndex(v => v !== null);
    return {
      label: r.artist.artist,
      data,
      borderColor: lineColor(idx),
      backgroundColor: `${lineColor(idx)}1f`,
      borderDash: lineDash(idx),
      borderWidth: 2.5,
      borderCapStyle: 'round',
      borderJoinStyle: 'round',
      cubicInterpolationMode: 'monotone',
      spanGaps: true,
      fill: rows.length === 1 ? 'start' : false,
      clip: false,
      // Alleen een stip op de laatste meting, met een randje in de achtergrondkleur.
      pointRadius: data.map((v, i) => i === last ? 5 : 0),
      pointHoverRadius: 6,
      pointBackgroundColor: lineColor(idx),
      pointBorderColor: surface,
      pointHoverBorderColor: surface,
      pointBorderWidth: 2,
      pointHoverBorderWidth: 2
    };
  });
  const guide = {
    id: 'guide',
    beforeDatasetsDraw(chart) {
      const point = chart.tooltip?.getActiveElements()[0]?.element;
      if (!point) return;
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(point.x, chartArea.top);
      ctx.lineTo(point.x, chartArea.bottom);
      ctx.stroke();
      ctx.restore();
    }
  };
  return new Chart(document.getElementById(canvas), {
    type: 'line',
    data: { labels: dates.map(shortDay), datasets },
    plugins: [guide],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      locale: 'nl-NL',
      animation: matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 700, easing: 'easeOutCubic' },
      layout: { padding: { top: 8, right: 10 } },
      font: { family: getComputedStyle(document.body).fontFamily },
      plugins: {
        legend: { display: false },
        tooltip: {
          itemSort: (x, y) => y.parsed.y - x.parsed.y,
          backgroundColor: surface, borderColor: grid, borderWidth: 1, cornerRadius: 10, padding: 12, caretSize: 0, caretPadding: 12,
          titleColor: text, bodyColor: text, titleFont: { size: 13 }, bodySpacing: 5, boxWidth: 9, boxHeight: 9, boxPadding: 6, usePointStyle: true,
          callbacks: {
            title: items => longDay(dates[items[0].dataIndex]),
            label: item => `${item.dataset.label}: ${formatCount(item.parsed.y)}`,
            labelColor: item => ({ borderColor: lineColor(item.datasetIndex), backgroundColor: lineColor(item.datasetIndex) }),
            labelPointStyle: () => ({ pointStyle: 'circle', rotation: 0 })
          }
        }
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkipPadding: 16, padding: 6 } },
        y: { grid: { color: grid }, border: { display: false }, ticks: { color: muted, maxTicksLimit: 6, padding: 8, callback: v => v >= 1000 ? `${(v / 1000).toLocaleString('nl-NL')}k` : formatCount(v) } }
      },
      interaction: { mode: 'index', intersect: false }
    }
  });
}

// Wie via een gedeelde link binnenkomt, heeft op deze website geen vorige pagina.
// Bladeren naar een andere deelnemer vervangt de pagina in de geschiedenis: 'Terug' blijft zo naar het overzicht
// gaan waar de bezoeker vandaan kwam. Wie rechtstreeks binnenkwam, onthoudt dat ook na het bladeren (direct).
const BROWSE = 'lvk2027_direct';
let cameDirect = history.state?.direct === true;
try {
  if (sessionStorage.getItem(BROWSE)) cameDirect = true;
  sessionStorage.removeItem(BROWSE);
} catch (e) { /* zonder opslag */ }
if (ARTIST && cameDirect) history.replaceState({ ...history.state, direct: true }, '');
const cameFromSite = !cameDirect && document.referrer.startsWith(`${location.origin}/`) && history.length > 1;
function browse(event, link) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return; // nieuw tabblad: gewone link
  event.preventDefault();
  if (!cameFromSite) try { sessionStorage.setItem(BROWSE, '1'); } catch (e) { /* zonder opslag */ }
  location.replace(link.href);
}
// Vorige en volgende op nummer; na de laatste begint het weer bij de eerste.
function browseLinks(a) {
  const list = [...artists].sort((x, y) => x.number - y.number), i = list.findIndex(x => x.number === a.number);
  const link = (other, text, word) => `<a href="${artistPage(other)}" onclick="browse(event, this)" title="${other.artist}" aria-label="${word} deelnemer: ${other.artist}" class="block px-2 py-2 -my-2 last:-mr-2 hover:underline">${text}</a>`;
  return `<nav aria-label="Bladeren door de deelnemers" class="flex gap-2">${link(list.at(i - 1), '‹ Vorige', 'Vorige')}${link(list[(i + 1) % list.length], 'Volgende ›', 'Volgende')}</nav>`;
}

// Bij teruggaan dezelfde plek op de pagina en dezelfde gemeente tonen.
addEventListener('pagehide', () => {
  if (!ARTIST) history.replaceState({ y: scrollY, map: mapSelected, groups, sorting }, '');
});
addEventListener('pageshow', e => {
  if (!e.persisted) return;
  showTheme(); // de modus kan op de andere pagina zijn gewijzigd
});

let artistChart = null;
// De spelers van YouTube en Spotify laden pas na een klik; tot die tijd gaat er niets naar hun speler.
// De video zit achter de hoes: een klik klapt die uit tot een speler over de hele breedte van het blok.
const coverBox = a => {
  const image = imageUrl(a) ? `<img src="${imageUrl(a)}" alt="Hoesje van ${a.title}" onerror="this.remove()" class="absolute inset-0 w-full h-full object-cover ${youtubeId(a) ? 'transition-transform duration-300 group-hover:scale-105' : ''}" />` : '';
  return `
      <div id="cover" class="relative shrink-0 self-start w-full max-w-[420px] sm:w-56 aspect-square rounded-xl overflow-hidden bg-slate-200">
        ${!youtubeId(a) ? image : `<button type="button" onclick="playVideo()" aria-label="Speel de video van ${a.artist} af" class="group absolute inset-0 w-full h-full rounded-xl overflow-hidden focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-yellow-400">
          ${image}
          <span class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 grid place-content-center w-16 h-16 rounded-full bg-red-700 shadow-lg group-hover:bg-red-800">
            <svg viewBox="0 0 24 24" class="w-8 h-8 translate-x-0.5" fill="#ffffff" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>
          </span>
        </button>`}
      </div>`;
};

const spotifyId = a => /\/track\/(\w{22})/.exec(a.spotifyUrl || '')?.[1];
// Even hoog als de compacte speler van Spotify (152 pixels), zodat er na de klik niets verspringt.
const spotifyBox = a => !spotifyId(a) ? '' : `
    <div id="spotify" class="relative h-[152px] rounded-xl overflow-hidden bg-surface/50 shadow-sm border border-slate-200">
      <button type="button" onclick="openSpotify()" class="group absolute inset-0 w-full h-full p-4 flex items-center gap-4 text-left rounded-xl hover:bg-slate-100 focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-yellow-400">
        <span class="shrink-0 ${SOURCES.spotify.color}"><svg viewBox="0 0 24 24" class="block w-16 h-16" aria-hidden="true">${SOURCES.spotify.icon}</svg></span>
        <span class="min-w-0">
          <span class="block text-lg font-bold">Luister via Spotify</span>
          <span class="block mt-1 text-xs text-slate-600">Spotify kan gegevens over je bezoek opslaan.</span>
        </span>
      </button>
    </div>`;

function openPlayer(box, src, title) {
  const frame = document.createElement('iframe');
  frame.src = src;
  frame.title = title;
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write';
  frame.allowFullscreen = true;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.className = 'absolute inset-0 w-full h-full border-0';
  document.getElementById(box).append(frame);
  frame.focus({ preventScroll: true });
}
const thisArtist = () => artists.find(x => x.number === ARTIST);
// Laat de hoes vloeiend van de oude naar de nieuwe plek en maat groeien of krimpen.
function toggleVideo(open) {
  const cover = document.getElementById('cover'), from = cover.getBoundingClientRect();
  cover.parentElement.classList.toggle('video-open', open);
  cover.querySelector('button').hidden = open;
  document.getElementById('videoHint').hidden = open;
  document.getElementById('closeVideo').hidden = !open;
  const to = cover.getBoundingClientRect(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) {
    cover.animate([{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
      { transformOrigin: '0 0', transform: 'none' }], { duration: 350, easing: 'ease-out' });
  }
  // Staat de speler niet helemaal in beeld, schuif de pagina er dan naartoe.
  const nav = document.getElementById('menu').offsetHeight;
  if (to.top < nav || (open && to.bottom > innerHeight)) scrollTo({ top: scrollY + to.top - nav - 8, behavior: calm ? 'auto' : 'smooth' });
}
function playVideo() {
  const a = thisArtist();
  toggleVideo(true);
  openPlayer('cover', `https://www.youtube-nocookie.com/embed/${youtubeId(a)}?autoplay=1&playsinline=1&rel=0&hl=nl`, `Video: ${a.artist} – ${a.title}`);
}
function closeVideo() {
  document.querySelector('#cover iframe').remove();
  toggleVideo(false);
  document.querySelector('#cover button').focus({ preventScroll: true });
}
function openSpotify() {
  const a = thisArtist(), box = document.getElementById('spotify');
  // De speler heeft zelf een gekleurde achtergrond; de rand van het blok zou er 2 pixels vanaf snoepen.
  box.classList.remove('border', 'bg-surface/50');
  box.replaceChildren();
  openPlayer('spotify', `https://open.spotify.com/embed/track/${spotifyId(a)}`, `Spotify: ${a.artist} – ${a.title}`);
}

async function renderArtist() {
  const rows = artists.map(standing);
  const row = rows.find(r => r.artist.number === ARTIST);
  const panel = document.getElementById('panel-artist');
  if (!row) {
    panel.innerHTML = '<p class="text-slate-600">De gegevens konden niet worden geladen. Ververs de pagina.</p>';
    return;
  }
  const a = row.artist;
  const total = r => currentValue(r, 'total');
  const place = ranks(rows, total).get(a.number);
  const semi = rows.filter(r => r.artist.semiFinal === a.semiFinal);
  const { date: since, moved } = placesMoved(rows, 'total');
  const semiPlace = ranks(semi, total).get(a.number);
  const dates = [...new Set(snapshots.map(s => s.date))].sort().filter(d => pointFor(row, 'total', d) !== null);
  const tile = (label, value, sub, strong) => `
    <div class="rounded-xl p-4 shadow-sm border border-slate-200 ${strong ? 'bg-slate-100' : 'bg-surface/50'}">
      <div class="text-xs font-semibold text-slate-600">${label}</div>
      <div class="mt-1 text-2xl font-bold">${value}</div>
      <div class="text-xs text-slate-600">${sub}</div>
    </div>`;
  const source = (label, data) => tile(label, data.last ? (data.last.value === 0 && label === 'Spotify' ? '&lt; 1.000' : formatCount(data.last.value)) : '–',
    data.growth === null ? '&nbsp;' : `${data.growth > 0 ? '+' : ''}${formatCount(data.growth)} sinds ${shortDay(data.previous.date)}`);

  panel.innerHTML = `
    <div class="flex items-center justify-between gap-4 text-sm font-semibold text-slate-700">
      <a href="./#deelnemers" ${cameFromSite ? 'onclick="history.back(); return false"' : ''} class="block w-fit hover:underline">← ${cameFromSite ? 'Terug' : 'Alle deelnemers'}</a>
      ${browseLinks(a)}
    </div>
    <div class="bg-surface/50 rounded-xl p-4 shadow-sm border border-slate-200 flex flex-col sm:flex-row gap-4 sm:gap-6">
      ${coverBox(a)}
      <div class="min-w-0 flex-1 flex flex-col justify-between gap-5">
        <div>
          <span class="inline-block text-xs font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded">#${a.number} · Halve finale ${a.semiFinal}</span>
          ${a.replacedArtist ? '<span class="inline-block text-xs font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded">Vervanger</span>' : ''}
          <h2 class="mt-2 text-3xl font-bold tracking-tight">${a.artist}</h2>
          <p class="mt-1 text-lg text-slate-700">${a.title}</p>
          <p class="mt-1 text-sm text-slate-600">${a.city} · ${a.region}</p>
          ${youtubeId(a) ? '<p id="videoHint" class="mt-3 text-xs text-slate-600">Druk op de hoes voor de video. YouTube kan dan gegevens over je bezoek opslaan.</p>' : ''}
        </div>
        <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="button" onclick="share()" class="rounded-lg bg-red-700 text-white text-sm font-semibold px-4 py-2 hover:bg-red-800">Deel deze stand</button>
          ${listenLink(a, 'youtube', 'w-7 h-7')}
          ${listenLink(a, 'spotify', 'w-7 h-7')}
          ${youtubeId(a) ? '<button type="button" id="closeVideo" hidden onclick="closeVideo()" class="rounded-lg border border-slate-300 text-sm font-semibold px-4 py-2 hover:bg-slate-100">Sluit video</button>' : ''}
        </div>
      </div>
    </div>
    ${spotifyBox(a)}
    <div class="grid grid-cols-2 lg:grid-cols-5 gap-4">
      <div class="col-span-2 lg:col-span-1">${tile('Positie', `${place ?? '–'} <span class="text-sm align-middle">${moveArrow(moved(a.number), since)}</span>`, `van ${rows.length} · ${semiPlace ?? '–'} van ${semi.length} in halve finale ${a.semiFinal}`, true)}</div>
      ${tile('Totaal', row.total === null ? '–' : formatCount(row.total), row.provisional ? 'streams, voorlopig' : 'streams')}
      ${tile('Per dag', row.perDay === null ? '–' : formatCount(row.perDay), row.days === null ? '&nbsp;' : `gemiddeld over ${row.days} ${row.days === 1 ? 'dag' : 'dagen'}`)}
      ${source('YouTube', row.youtube)}
      ${source('Spotify', row.spotify)}
    </div>
    <div class="grid ${a.lyricist || a.composer ? 'lg:grid-cols-2' : ''} gap-4">
    ${a.lyricist || a.composer ? `
    <div class="bg-surface/50 rounded-xl p-4 shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold">Credits</h3>
      <dl class="mt-2 grid sm:grid-cols-3 gap-x-6 gap-y-3 text-sm">
        ${[['Tekst', a.lyricist], ['Muziek', a.composer], ['Uitvoering', a.artist]].filter(([, names]) => names).map(([label, names]) => `
        <div><dt class="text-xs font-semibold text-slate-600">${label}</dt><dd class="mt-0.5">${names}</dd></div>`).join('')}
      </dl>
      <p class="mt-3 text-xs text-slate-600">Bron: Stichting LVK</p>
    </div>` : ''}
    ${lastYear(a)}
    </div>
    <div class="bg-surface/50 rounded-xl p-4 shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold">Verloop van het totaal</h3>
      ${dates.length > 1 ? '<div class="relative h-72 mt-3"><canvas id="artistChart" role="img" aria-label="Lijngrafiek van het totaal aantal streams per dag"></canvas></div>'
        : '<p class="mt-1 text-sm text-slate-600">Zodra er van meer dagen cijfers zijn, verschijnt hier de grafiek.</p>'}
    </div>`;
  if (dates.length > 1) await drawArtistChart(row, dates);
}

let redrawArtistChart = () => {};
async function drawArtistChart(row, dates) {
  redrawArtistChart = () => drawArtistChart(row, dates);
  try { await loadChartCode(); } catch (e) { return; }
  if (artistChart) artistChart.destroy();
  artistChart = drawLines('artistChart', [row], dates, (r, d) => pointFor(r, 'total', d));
}

// ---- Deelname aan het LVK 2026 (bron: scorelijsten van de Stichting LVK) ----
const medalColors = rank => ({ 1: 'medal-gold', 2: 'medal-silver', 3: 'medal-bronze' })[rank] ?? 'bg-slate-100 text-slate-900';
const finalBadge = (a, prefix = 'F2026: ') => a.lvk2026?.finalRank
  ? `<span class="inline-block align-baseline whitespace-nowrap text-xs font-bold px-2 py-0.5 rounded ${medalColors(a.lvk2026.finalRank)}" title="${a.lvk2026.finalRank}e plaats in de finale van het LVK 2026">${prefix}${a.lvk2026.finalRank}e</span>` : '';

function lastYear(a) {
  const y = a.lvk2026;
  const box = (badge, title, text) => `
    <div class="bg-surface/50 rounded-xl p-4 shadow-sm border border-slate-200">
      <h3 class="text-lg font-bold">LVK 2026</h3>
      <div class="mt-3 flex items-center gap-4">
        ${badge}
        <div class="min-w-0"><p class="font-semibold">${title}</p><p class="mt-0.5 text-sm text-slate-600">${text}</p></div>
      </div>
      <p class="mt-3 text-xs text-slate-600">Bron: scorelijsten Stichting LVK</p>
    </div>`;
  const medal = (text, colors) => `<span aria-hidden="true" class="shrink-0 grid place-content-center w-14 h-14 rounded-full text-xl font-extrabold ${colors}">${text}</span>`;
  if (!y) return box(medal('–', 'bg-slate-100 text-slate-600'), 'Niet bij de 60 halvefinalisten', 'Onder deze naam stond er in 2026 geen nummer in de halve finales.');
  const colors = medalColors(y.finalRank);
  const semi = `${y.semiFinalRank}e van de 60 in de halve finales`;
  return y.finalRank
    ? box(medal(`${y.finalRank}e`, colors), y.finalRank === 1 ? 'Winnaar van het LVK 2026' : `${y.finalRank}e plaats in de finale`, `Met “${y.title}” · ${semi}`)
    : box(medal(`${y.semiFinalRank}e`, colors), `Halvefinalist · ${semi}`, `Met “${y.title}” · niet in de finale`);
}

// ---- Releasekalender ----
const DAY = 86400000;
const weekDay = d => new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d));
const coverStyle = a => {
  const i = artists.indexOf(a), rows = Math.ceil(artists.length / 10);
  const version = document.getElementById('panel-releases').dataset.covers;
  return `background-image:url(assets/share/covers.jpg?v=${version});background-size:1000% ${rows * 100}%;background-position:${(i % 10) * 100 / 9}% ${Math.floor(i / 10) * 100 / Math.max(1, rows - 1)}%`;
};
const noise = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }; // vaste 'toevalsgetallen'
const FESTIVE = ['#ef4444', '#facc15', '#22c55e'];
let releases = [];
let skyWidth = 0;

function renderReleases() {
  if (!releases.length) {
    releases = artists.map(standing).filter(r => releaseDate(r.artist))
      .map(r => ({ artist: r.artist, total: r.total, date: releaseDate(r.artist) }))
      .sort((x, y) => x.date.localeCompare(y.date) || x.artist.number - y.artist.number);
    renderReleaseMonths();
  }
  renderReleaseSky();
}

function renderReleaseSky() {
  const box = document.getElementById('releaseScroll'), sky = document.getElementById('releaseSky');
  const width = Math.max(1080, box.clientWidth);
  if (!box.clientWidth || width === skyWidth || !releases.length) return;
  skyWidth = width;
  const first = Date.parse(releases[0].date) - 3 * DAY, last = Date.parse(releases.at(-1).date) + 4 * DAY;
  const edge = 40;
  const xOf = d => edge + (Date.parse(d) - first) / (last - first) * (width - 2 * edge);
  const most = Math.max(...releases.map(r => r.total ?? 0)) || 1;

  // Kleine ballonnen onderaan, grote bovenaan; elke ballon zoekt de laagste vrije plek bij zijn dag.
  const placed = [];
  for (const r of [...releases].sort((x, y) => (x.total ?? 0) - (y.total ?? 0))) {
    const radius = 14 + 36 * Math.sqrt((r.total ?? 0) / most), x0 = xOf(r.date);
    let best = null;
    for (let dx = -110; dx <= 110; dx += 10) {
      const x = x0 + dx;
      if (x < radius + 8 || x > width - radius - 8) continue;
      for (let y = 98 + radius; y < 1200; y += 6) {
        const cost = y + Math.abs(dx) * 1.2;
        if (best && cost >= best.cost) break;
        if (placed.every(p => Math.hypot(p.x - x, (p.y - y) * 0.92) > p.radius + radius + 5)) { best = { x, y, cost }; break; }
      }
    }
    placed.push({ ...r, x0, radius, x: best.x, y: best.y });
  }
  const height = Math.max(...placed.map(p => p.y + p.radius)) + 80, ground = height - 34;
  const order = [...placed].sort((x, y) => x.date.localeCompare(y.date) || y.y - x.y);
  const delay = p => ((Date.parse(p.date) - Date.parse(releases[0].date)) / (last - first) * 3 + noise(p.artist.number) * 0.25).toFixed(2);

  // Skyline: huizen, een kerk met twee torens en een reuzenrad, steeds op vaste plekken.
  let houses = '', lights = '';
  for (let x = -6, i = 0; x < width + 20; i++) {
    const w = 20 + noise(i) * 24, h = 14 + noise(i + 50) * 26, y = ground - h;
    houses += noise(i + 90) > 0.45 ? `M${x} ${ground}V${y}l${w / 2} -${w * 0.42}l${w / 2} ${w * 0.42}V${ground}Z` : `M${x} ${ground}V${y - 6}h${w * 0.25}v-5h${w * 0.5}v5h${w * 0.25}V${ground}Z`;
    for (let k = 0; k < 2; k++) if (noise(i * 3 + k) > 0.35) lights += `<rect x="${(x + w * (0.25 + k * 0.36)).toFixed(1)}" y="${(y + 5 + noise(i + k) * 5).toFixed(1)}" width="3.5" height="5"/>`;
    x += w + (noise(i + 200) > 0.8 ? 8 : 0);
  }
  const church = x => `M${x} ${ground}v-62l9 -26l9 26v62zM${x + 46} ${ground}v-62l9 -26l9 26v62zM${x + 14} ${ground}v-46l18 -16l18 16v46z`;
  const wheelX = width * 0.2, wheelY = ground - 52;
  const wheel = `<g stroke="#0b1026" fill="none" stroke-width="2.5"><path d="M${wheelX - 24} ${ground}L${wheelX} ${wheelY}L${wheelX + 24} ${ground}"/><g class="wheel" style="transform-origin:${wheelX}px ${wheelY}px"><circle cx="${wheelX}" cy="${wheelY}" r="42"/>${
    [...Array(10)].map((_, i) => { const t = i * Math.PI / 5, x = wheelX + 42 * Math.cos(t), y = wheelY + 42 * Math.sin(t); return `<path d="M${wheelX} ${wheelY}L${x.toFixed(1)} ${y.toFixed(1)}" stroke-width="1.2"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${FESTIVE[i % 3]}" stroke-width="1"/>`; }).join('')}</g></g>`;
  const burst = (x, y, size, color, wait) => `<g class="burst" style="transform-origin:${x}px ${y}px;animation-delay:${wait}s" stroke="${color}" stroke-width="2" stroke-linecap="round">${
    [...Array(14)].map((_, i) => { const t = i * Math.PI / 7, far = size * (i % 2 ? 0.72 : 1); return `<path d="M${(x + Math.cos(t) * size * 0.35).toFixed(1)} ${(y + Math.sin(t) * size * 0.35).toFixed(1)}L${(x + Math.cos(t) * far).toFixed(1)} ${(y + Math.sin(t) * far).toFixed(1)}"/>`; }).join('')}</g>`;
  const stars = [...Array(70)].map((_, i) => `<circle cx="${(noise(i) * width).toFixed(0)}" cy="${(noise(i + 300) * height * 0.7).toFixed(0)}" r="${(0.6 + noise(i + 600)).toFixed(1)}" opacity="${(0.25 + noise(i + 900) * 0.5).toFixed(2)}"/>`).join('');
  const confetti = [...Array(60)].map((_, i) => `<rect x="${(noise(i + 11) * width).toFixed(0)}" y="-12" width="5" height="9" rx="1" fill="${FESTIVE[i % 3]}" class="confetti" style="--fall:${height}px;--turn:${Math.round(noise(i + 40) * 720 - 360)}deg;animation-duration:${(7 + noise(i + 70) * 8).toFixed(1)}s;animation-delay:-${(noise(i + 140) * 15).toFixed(1)}s"/>`).join('');

  const eleven = xOf(`${releases[0].date.slice(0, 4)}-11-11`);
  const ticks = [];
  for (let t = first; t <= last; t += DAY) {
    const d = new Date(t).toISOString().slice(0, 10), day = Number(d.slice(8)), x = xOf(d).toFixed(1), busy = releases.some(r => r.date === d);
    ticks.push(`<circle cx="${x}" cy="${ground}" r="${busy ? 3.5 : 1.5}" fill="${busy ? '#facc15' : '#94a3b8'}"/>`);
    if ([1, 11, 21].includes(day)) ticks.push(`<text x="${x}" y="${height - 11}" text-anchor="middle" fill="#fff" font-size="12" font-weight="${day === 1 ? 800 : 500}">${shortDay(d)}</text>`);
  }
  const strings = order.map(p => {
    const top = height - p.y + p.radius, mid = (top + ground) / 2, sway = 14 * (noise(p.artist.number + 5) - 0.5) * 2;
    return `<path pathLength="1" class="string" style="animation-delay:${delay(p)}s" d="M${p.x0.toFixed(1)} ${ground}C${(p.x0 + sway).toFixed(1)} ${mid.toFixed(1)} ${(p.x - sway).toFixed(1)} ${mid.toFixed(1)} ${p.x.toFixed(1)} ${(top + 5).toFixed(1)}"/>`;
  }).join('');

  sky.style.width = `${width}px`;
  sky.style.height = `${height}px`;
  sky.innerHTML = `
    <svg aria-hidden="true" width="${width}" height="${height}" class="absolute inset-0">
      <defs><linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#facc15" stop-opacity="0"/><stop offset="1" stop-color="#facc15" stop-opacity=".55"/></linearGradient></defs>
      <g fill="#fff">${stars}</g>
      <path d="M${eleven - 34} 40L${eleven - 4} ${ground}h8L${eleven + 34} 40Z" fill="url(#beam)"/>
      ${burst(width * 0.09, height * 0.3, 44, '#facc15', 0)}${burst(width * 0.24, height * 0.17, 58, '#f87171', 1.3)}${burst(width * 0.34, height * 0.42, 34, '#4ade80', 2.4)}${burst(width * 0.95, height * 0.14, 40, '#facc15', 0.7)}
      ${confetti}
      ${wheel}<path d="${houses}${church(width * 0.055)}${church(width * 0.76)}" fill="#0b1026"/><g fill="#fde68a" opacity=".85">${lights}</g>
      <rect y="${ground}" width="${width}" height="${height - ground}" fill="#0b1026"/>
      <g fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1">${strings}</g>
      <path d="M0 ${ground}H${width}" stroke="#94a3b8" stroke-width="1"/>${ticks.join('')}
      <text x="${eleven}" y="30" text-anchor="middle" fill="#fde68a" font-size="15" font-weight="800">11-11</text>
    </svg>
    ${order.map((p, i) => {
      const a = p.artist, size = p.radius * 2;
      const side = p.x < 130 ? 'left-0' : p.x > width - 130 ? 'right-0' : 'left-1/2 -translate-x-1/2';
      return `
      <a href="${artistPage(a)}" aria-label="${a.artist}, ${a.title}, ${weekDay(p.date)}" class="balloon group absolute" style="left:${(p.x - p.radius).toFixed(1)}px;top:${(height - p.y - p.radius).toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px">
        <span class="rise block w-full h-full" style="--from:${(p.y + p.radius).toFixed(0)}px;animation-delay:${delay(p)}s"><span class="bob block w-full h-full" style="animation-delay:-${(noise(i) * 5).toFixed(1)}s">
          <span class="balloon-skin block w-full h-full rounded-full" style="--rim:${FESTIVE[a.number % 3]};${coverStyle(a)}"></span>
        </span></span>
        <span class="balloon-label ${side}"><b class="block">${a.artist}</b>${a.title}<span class="block">${shortDay(p.date)}${p.total === null ? '' : ` · ${formatCount(p.total)} streams`}</span></span>
      </a>`;
    }).join('')}`;
  if (width > box.clientWidth) box.scrollLeft = eleven - 60;
}

const mark = text => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
let keys = '';
addEventListener('keydown', event => {
  if (activeTab !== 'releases' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key !== 'Enter') {
    if (event.key.length === 1) keys = (keys + event.key.toLowerCase()).slice(-9);
    return;
  }
  const match = mark(keys) === 2892306329;
  keys = '';
  if (!match) return;
  event.preventDefault();
  toggleReleaseShow();
});

function toggleReleaseShow() {
  const show = document.getElementById('releaseShow');
  if (show.classList.toggle('hidden')) return;
  replayReleases();
  show.scrollIntoView({ block: 'start' });
}

let steps = 0, stepTime = 0;
document.getElementById('releaseMonths').addEventListener('click', event => {
  if (!event.target.closest('.release-final')) { steps = 0; return; }
  steps = event.timeStamp - stepTime < 3000 ? steps + 1 : 1;
  stepTime = event.timeStamp;
  if (steps < 11) return;
  steps = 0;
  toggleReleaseShow();
});

function replayReleases() {
  skyWidth = 0;
  document.getElementById('releaseSky').innerHTML = '';
  const box = document.getElementById('releaseScroll'), x = box.scrollLeft;
  renderReleaseSky();
  box.scrollLeft = x;
}

// Van de maand van de eerste release tot en met de maand van de finale.
function renderReleaseMonths() {
  const months = [];
  for (let m = releases[0].date.slice(0, 7); m <= EVENTS.at(-1).start.slice(0, 7);) {
    months.push(m);
    const next = new Date(`${m}-01T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    m = next.toISOString().slice(0, 7);
  }
  document.getElementById('releaseMonths').innerHTML = months.map(m => {
    const start = new Date(`${m}-01T00:00:00Z`), count = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const inMonth = releases.filter(r => r.date.startsWith(m)).length;
    const cells = [...Array(count)].map((_, i) => {
      const d = `${m}-${String(i + 1).padStart(2, '0')}`, list = releases.filter(r => r.date === d), event = EVENTS.find(e => e.start.startsWith(d));
      const place = i ? '' : `style="grid-column-start:${(start.getUTCDay() + 6) % 7 + 1}"`;
      const now = d === today();
      const ring = now ? 'is-today' : d.endsWith('-11-11') ? 'ring-2 ring-yellow-400' : '';
      const current = now ? 'aria-current="date"' : '';
      if (event) return `<div ${place} ${current} title="${event.name}" class="${ring} aspect-square rounded-lg p-1 flex flex-col justify-between text-white ${event.name === 'Finale' ? 'release-final select-none touch-manipulation' : 'bg-red-700'}"><span class="text-xs font-bold">${i + 1}</span><span class="text-center text-xs lg:text-sm font-extrabold leading-none pb-1">${event.name === 'Finale' ? 'Finale' : event.name.replace('Halve finale ', 'HF')}</span></div>`;
      if (d === FINALISTS_DAY) return `<button type="button" ${place} ${current} onclick="showDay('${d}')" aria-label="${i + 1}, Top 20: bekendmaking van de 20 finalisten" title="Bekendmaking van de 20 finalisten" class="${ring} medal-gold relative aspect-square rounded-lg p-0 text-left hover:scale-110 focus-visible:z-10 transition-transform"><span class="absolute left-1 top-0.5 lg:top-1 text-xs font-bold">${i + 1}</span><span class="absolute inset-x-0 bottom-0.5 lg:bottom-2 text-center text-[10px] min-[360px]:text-xs lg:text-sm font-extrabold leading-none min-[360px]:leading-none lg:leading-none">Top <br class="lg:hidden" />20</span></button>`;
      if (!list.length) return `<div ${place} ${current} class="aspect-square rounded-lg p-1 text-xs ${now ? 'bg-slate-900 text-surface font-bold flex flex-col justify-between' : 'text-slate-600 bg-slate-100/60'} ${ring}">${i + 1}${now ? '<span class="hidden sm:block text-center pb-1">Vandaag</span><span class="sr-only sm:hidden">Vandaag</span>' : ''}</div>`;
      const shown = list.slice(0, 4);
      return `<button type="button" ${place} ${current} onclick="showDay('${d}')" aria-label="${weekDay(d)}: ${list.map(r => r.artist.artist).join(', ')}" class="relative aspect-square rounded-lg overflow-hidden shadow hover:scale-110 hover:z-10 focus-visible:z-10 transition-transform ${ring}">
        <span class="absolute inset-0 grid gap-px ${shown.length > 1 ? 'grid-cols-2' : ''} ${shown.length > 2 ? 'grid-rows-2' : ''}">${shown.map((r, k) => `<span class="${shown.length === 3 && !k ? 'row-span-2' : ''} overflow-hidden relative"><span class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-full aspect-square" style="${coverStyle(r.artist)}"></span></span>`).join('')}</span>
        <span class="absolute left-0.5 top-0.5 rounded bg-black/75 text-white text-xs font-bold px-1">${i + 1}</span>
        ${list.length > 1 ? `<span class="absolute right-0.5 bottom-0.5 rounded-full bg-yellow-400 text-black text-xs font-extrabold px-1.5">${list.length}</span>` : ''}
      </button>`;
    }).join('');
    return `
      <div class="bg-surface/50 rounded-xl p-4 shadow-sm border border-slate-200">
        <div class="flex items-baseline justify-between"><h3 class="text-lg font-bold first-letter:uppercase">${new Intl.DateTimeFormat('nl-NL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start)}</h3><span class="text-xs text-slate-600">${inMonth ? `${inMonth} ${inMonth === 1 ? 'release' : 'releases'}` : m === EVENTS[0].start.slice(0, 7) ? 'Halve finales, finalisten en finale' : ''}</span></div>
        <div class="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5">${['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map(w => `<div class="text-center text-xs text-slate-600">${w}</div>`).join('')}${cells}</div>
      </div>`;
  }).join('');
}

// Bekendmaking en loting van de 20 finalisten (bron: tijdpad op stichtinglvk.nl).
const FINALISTS_DAY = '2027-01-24';

function showDay(date) {
  const dialog = document.getElementById('dayDialog');
  const news = date !== FINALISTS_DAY ? '' : `
      <p class="mt-3 font-semibold">Bekendmaking van de 20 finalisten</p>
      <p class="mt-1 text-sm text-slate-600">Op L1 tussen 11.00 en 15.00 uur.</p>`;
  dialog.innerHTML = `
    <div class="p-4">
      <h2 id="dayTitle" class="text-lg font-bold first-letter:uppercase">${weekDay(date)}</h2>${news}
      <ul class="mt-3 space-y-1">${releases.filter(r => r.date === date).map(({ artist: a, total }) => `
        <li><a href="${artistPage(a)}" class="flex items-center gap-3 rounded-lg p-1.5 hover:bg-slate-100">
          <span class="shrink-0 w-14 h-14 rounded-lg" style="${coverStyle(a)}"></span>
          <span class="min-w-0"><span class="block font-semibold">${a.artist}</span><span class="block text-sm text-slate-600">${a.title}</span><span class="block text-xs text-slate-600">${total === null ? '' : `${formatCount(total)} streams`}</span></span>
        </a></li>`).join('')}</ul>
      <button type="button" onclick="this.closest('dialog').close()" class="mt-3 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100">Sluiten</button>
    </div>`;
  dialog.showModal();
}

let releaseResize = 0;
addEventListener('resize', () => {
  clearTimeout(releaseResize);
  releaseResize = setTimeout(() => { if (activeTab === 'releases') renderReleaseSky(); }, 200);
});

// Op een telefoon het deelmenu van het toestel, anders een klein eigen venster.
async function share() {
  const a = artists.find(x => x.number === ARTIST);
  const url = location.origin + location.pathname + (a ? '' : location.hash);
  const place = a && ranks(artists.map(standing), r => currentValue(r, 'total')).get(a.number);
  const text = a
    ? `${a.artist} staat met "${a.title}" op positie ${place ?? '–'} in de streamstand van het LVK 2027.`
    : 'Volg de dagelijkse streamstand van het LVK 2027.';
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: document.title, text, url }); } catch (e) {}
    return;
  }
  document.getElementById('shareWhatsapp').href = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
  document.getElementById('shareFacebook').href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  const copy = document.getElementById('shareCopy');
  copy.textContent = 'Link kopiëren';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = 'Gekopieerd!';
    } catch (e) {
      copy.textContent = url;
    }
  };
  document.getElementById('shareDialog').showModal();
}

// Tijden volgens stichtinglvk.nl: uitzendingen op L1 en aanvang finale. Nederlandse wintertijd (+01:00).
// De namen en data staan ook in index.html, zodat ze er meteen staan.
const EVENTS = [
  { name: 'Halve finale 1', date: '8 jan', start: '2027-01-08T18:00:00+01:00' },
  { name: 'Halve finale 2', date: '15 jan', start: '2027-01-15T18:00:00+01:00' },
  { name: 'Halve finale 3', date: '22 jan', start: '2027-01-22T18:00:00+01:00' },
  { name: 'Finale', date: '29 jan', start: '2027-01-29T20:00:00+01:00' }
];

function countdown(event) {
  const left = Math.ceil((Date.parse(event.start) - Date.now()) / 1000);
  if (left <= 0) return today() === event.start.slice(0, 10) ? 'Begonnen!' : 'Geweest';
  const two = n => String(n).padStart(2, '0');
  return `${Math.floor(left / 86400)}d ${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
}

function startCountdowns() {
  const box = document.getElementById('countdowns');
  const timers = box.querySelectorAll('[role=timer]');
  const tick = () => {
    EVENTS.forEach((e, i) => { timers[i].textContent = countdown(e); });
    updateParty();
  };
  tick();
  setInterval(tick, 1000);
}

// ---- De site viert mee: podium op de avond van een (halve) finale, confetti voor de winnaar ----
// Voorbeeld bekijken: ?voorbeeld=hf1, hf2, hf3, finale of winnaar achter het adres.
const PREVIEW = new URLSearchParams(location.search).get('voorbeeld');
const SHOW_BEFORE = 3600000, SHOW_AFTER = 6 * 3600000; // van een uur voor tot zes uur na de start
let partyKey = '';

function partyNow() {
  const preview = { hf1: 0, hf2: 1, hf3: 2, finale: 3 }[PREVIEW];
  if (preview !== undefined) return { event: EVENTS[preview], started: true };
  if (PREVIEW === 'winnaar') {
    // Er is nog geen uitslag: het voorbeeld gebruikt het eerste nummer van de lijst.
    return artists.length ? { winner: artists.find(a => a.winner === true) ?? artists[0] } : null;
  }
  const event = EVENTS.find(e => Date.now() >= Date.parse(e.start) - SHOW_BEFORE && Date.now() < Date.parse(e.start) + SHOW_AFTER);
  const winner = artists.find(a => a.winner === true);
  if (winner) return { winner };
  return event ? { event, started: Date.now() >= Date.parse(event.start) } : null;
}

// Vier opvallende kleuren uit het hoesje van de winnaar.
async function coverColors(a) {
  try {
    const image = new Image();
    image.src = `assets/share/covers.jpg?v=${document.getElementById('panel-releases').dataset.covers}`;
    await image.decode();
    const canvas = document.createElement('canvas'), size = 24, i = artists.indexOf(a), tile = image.width / 10;
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, (i % 10) * tile, Math.floor(i / 10) * tile, tile, tile, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size), hues = new Map();
    for (let p = 0; p < data.length; p += 4) {
      const [r, g, b] = [data[p], data[p + 1], data[p + 2]].map(v => v / 255), max = Math.max(r, g, b), range = max - Math.min(r, g, b);
      if (range < 0.18) continue; // grijs, zwart en wit tellen niet mee
      const hue = (max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4) * 60;
      const key = Math.round(hue / 30) % 12;
      hues.set(key, (hues.get(key) ?? 0) + range);
    }
    const best = [...hues].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([key]) => `hsl(${key * 30} 90% 60%)`);
    return best.length ? [...best, '#ffffff'] : FESTIVE;
  } catch (e) {
    return FESTIVE;
  }
}

const confettiRain = (count, colors, seconds, loop) => [...Array(count)].map((_, i) =>
  `<i style="left:${(noise(i + 3) * 100).toFixed(1)}%;background:${colors[i % colors.length]};--turn:${Math.round(noise(i + 40) * 1440 - 720)}deg;--drift:${Math.round(noise(i + 80) * 120 - 60)}px;animation-duration:${(seconds * (0.6 + noise(i + 70) * 0.6)).toFixed(1)}s;animation-delay:${loop ? '-' : ''}${(noise(i + 140) * seconds * (loop ? 1 : 0.5)).toFixed(1)}s;animation-iteration-count:${loop ? 'infinite' : 1}"></i>`).join('');

async function updateParty() {
  const party = partyNow();
  const key = !party ? '' : party.winner ? `winner-${party.winner.number}` : `${party.event.name}-${party.started}`;
  if (key === partyKey) return;
  partyKey = key;
  const header = document.querySelector('header'), stage = document.getElementById('stage'), line = document.getElementById('partyLine');
  header.classList.toggle('is-show', !!party);
  line.classList.toggle('hidden', !party);
  if (!party) { stage.innerHTML = ''; return; }
  const example = PREVIEW ? '<span class="rounded bg-white text-slate-900 px-1.5 py-0.5 text-xs font-bold" style="background:#fff;color:#0f172a;text-shadow:none">Voorbeeld</span>' : '';
  const beams = ['#fde047', '#f87171', '#ffffff', '#4ade80', '#fde047'].map((color, i) =>
    `<b style="left:${6 + i * 22}%;--beam:${color};--from:${i % 2 ? 24 : -26}deg;--to:${i % 2 ? -22 : 20}deg;animation-duration:${5 + i * 0.8}s"></b>`).join('');

  if (party.event) {
    const { event, started } = party, final = event.name === 'Finale';
    const time = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).format(new Date(event.start));
    stage.innerHTML = `${beams}<span class="crowd"></span>`;
    const group = final ? (finalistsKnown() ? 'finalists' : null) : event.name.slice(-1);
    line.innerHTML = `${example}
      ${started ? '<span class="live-dot" aria-hidden="true"></span>' : ''}<strong>${started ? 'Nu bezig' : 'Vanavond'}: ${final ? 'de finale van het LVK 2027' : event.name.toLowerCase()}</strong>${started ? '' : `<span>vanaf ${time} uur</span>`}
      ${group && !ARTIST ? `<button type="button" onclick="showParticipants('${group}')" class="rounded-lg bg-white/20 hover:bg-white/30 px-3 py-1.5 font-semibold">Bekijk de 20 deelnemers</button>` : ''}`;
    return;
  }

  const a = party.winner;
  line.innerHTML = `${example}<a href="${artistPage(a)}" class="flex items-center gap-3 rounded-lg bg-white/15 hover:bg-white/25 p-2 pr-4 text-left">
    <span class="shrink-0 w-12 h-12 rounded-md" style="${coverStyle(a)}"></span>
    <span><span class="block text-xs font-semibold">${example ? 'Zo ziet de winnaar eruit' : 'Winnaar van het LVK 2027'}</span><strong class="block text-lg leading-tight">${a.artist}</strong><span class="block text-xs">${a.title}</span></span></a>`;
  const colors = await coverColors(a);
  if (partyKey !== key) return;
  stage.innerHTML = `${beams}${confettiRain(36, colors, 7, true)}<span class="crowd"></span>`;
  // Eén keer per bezoek over de hele pagina.
  let seen = false;
  try { seen = !PREVIEW && sessionStorage.getItem('lvk2027_confetti') === key; sessionStorage.setItem('lvk2027_confetti', key); } catch (e) {}
  if (seen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rain = document.createElement('div');
  rain.className = 'confetti-rain';
  rain.setAttribute('aria-hidden', 'true');
  rain.innerHTML = confettiRain(140, colors, 6, false);
  document.body.append(rain);
  setTimeout(() => rain.remove(), 11000);
}

function showParticipants(group) {
  groups.standings = group;
  showGroups();
  renderStandings();
  showTab('standings');
  document.getElementById('panel-standings').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showTheme() {
  applyTheme();
  const button = document.getElementById('themeToggle');
  button.setAttribute('aria-label', isDark() ? 'Lichte modus aanzetten' : 'Donkere modus aanzetten');
  button.title = button.getAttribute('aria-label');
  // Kaart en grafiek hebben eigen kleuren en worden opnieuw getekend.
  if (mapData && activeTab === 'map') renderMap();
  if (streamsChart) renderStreamsChart();
  redrawArtistChart(); // alleen de grafiek, zodat een video gewoon doorspeelt
}

function toggleTheme() {
  const next = isDark() ? 'light' : 'dark';
  try { localStorage.setItem('lvk2027_theme', next); } catch (e) {}
  document.documentElement.classList.toggle('dark', next === 'dark');
  showTheme();
}

systemDark.addEventListener('change', showTheme);
showTheme();
startCountdowns();
if (ARTIST) {
  document.getElementById('panel-standings').classList.add('hidden');
  document.getElementById('panel-artist').classList.remove('hidden');
  const tab = document.getElementById('tab-standings');
  tab.classList.remove('bg-red-700', 'text-white');
  tab.classList.add('text-slate-700', 'hover:bg-slate-100');
} else {
  addEventListener('hashchange', () => {
    if (location.hash) openFromHash();
    else showTab('standings'); // met de terugknop terug naar de beginpagina
  });
  openFromHash();
}
loadData();

// ---- Installeren als app ----
const isApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const showInstall = show => document.getElementById('installButton').classList.toggle('hidden', !show);
let installPrompt = null;

// Android en computers melden zelf wanneer installeren kan; op een iPhone kan het alleen via het deelmenu.
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  showInstall(true);
});
addEventListener('appinstalled', () => {
  showInstall(false);
  window.goatcounter?.count?.({ path: 'app-geinstalleerd', title: 'App geïnstalleerd', event: true });
});
if (isApple && !isApp) showInstall(true);

async function installApp() {
  if (!installPrompt) return document.getElementById('installDialog').showModal();
  const prompt = installPrompt;
  installPrompt = null; // de browser staat maar één keer vragen toe
  showInstall(false);
  await prompt.prompt();
}

const showOffline = () => document.getElementById('offline').classList.toggle('hidden', navigator.onLine);
addEventListener('online', showOffline);
addEventListener('offline', showOffline);
showOffline();

if ('serviceWorker' in navigator) {
  addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      if (!isApp) return;
      // In de app ook de kaart, grafiek en kalender alvast bewaren voor onderweg.
      await navigator.serviceWorker.ready;
      const covers = document.getElementById('panel-releases').dataset.covers;
      for (const file of ['data/gemeenten.json', 'assets/chart.min.js', `assets/share/covers.jpg?v=${covers}`]) await fetch(file);
    } catch (e) { /* zonder geheugen werkt de website gewoon */ }
  });
}
