// Geheugen van de app: met internet altijd de nieuwste versie, zonder internet de laatst bewaarde.
// Uitzetten: vervang de inhoud van dit bestand door
//   self.addEventListener('activate', () => self.registration.unregister());
const CACHE = 'lvk-monitor-1';
const WAIT = 5000; // bij slecht bereik na 5 seconden de bewaarde versie tonen

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('./', { cache: 'no-cache' });
    if (!page.ok) throw new Error('Startpagina niet bereikbaar');
    const files = (await page.clone().text()).match(/assets\/(?:app\.js|style\.css)\?v=[0-9a-f]+/g) ?? [];
    await cache.put('./', page);
    await cache.addAll([...files, 'assets/icon.svg', 'data/artists.json', 'data/snapshots.json', 'data/updated.json']);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('lvk-monitor-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

// Bewaart een antwoord en ruimt een oudere versie van hetzelfde bestand (?v=...) op.
async function keep(request, response) {
  if (!response.ok || response.redirected) return;
  const cache = await caches.open(CACHE), copy = response.clone();
  await cache.delete(request, { ignoreSearch: true });
  await cache.put(request, copy);
}

async function newestFirst(event, fallback) {
  const { request } = event, cache = await caches.open(CACHE);
  const network = fetch(request).then(response => {
    event.waitUntil(keep(request, response.clone()).catch(() => {}));
    return response;
  });
  network.catch(() => {});
  const saved = await cache.match(request, { ignoreSearch: true });
  if (!saved) return network.catch(error => { if (fallback) return fallback(); throw error; });
  const slow = new Promise(resolve => setTimeout(resolve, WAIT, saved));
  return Promise.race([network.catch(() => saved), slow]);
}

// Bestanden met een versienummer veranderen nooit: eerst het geheugen, dat is het snelst.
async function savedFirst(event) {
  const { request } = event, cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  try {
    const response = await fetch(request);
    event.waitUntil(keep(request, response.clone()).catch(() => {}));
    return response;
  } catch (error) {
    const older = await cache.match(request, { ignoreSearch: true });
    if (older) return older;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return; // hoesjes en statistieken: gewoon via internet
  if (request.mode === 'navigate') event.respondWith(newestFirst(event, () => Response.redirect(new URL('./#deelnemers', self.registration.scope).href)));
  else if (url.searchParams.has('v')) event.respondWith(savedFirst(event));
  else event.respondWith(newestFirst(event));
});
