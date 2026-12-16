/*
 * coi-serviceworker: cross-origin isolation and offline cache, in one worker.
 *
 * 1. Adds COOP/COEP headers to every response so SharedArrayBuffer works on hosts that
 *    cannot set headers (the C++ compiler needs it).
 * 2. Caches the app so it opens offline:
 *    - the build's files (listed in /sw-precache.json) are cached on install, in a cache named for the build
 *    - /assets/* is served cache first
 *    - page loads go network first and fall back to the cached index.html
 *    - the C++ compiler, Pyodide and Monaco are cached the first time they are used (a separate cache, renamed when
 *      the compiler or Pyodide files change)
 *    - the API and the Rust Playground are never cached
 *
 * When loaded as a <script> it registers itself and reloads once so the worker takes control.
 * A new version waits until the app asks for it (message SKIP_WAITING), so open tabs are not swapped under the user.
 */

(function () {
  if (typeof window === 'undefined') {
    // ── Service Worker context ──────────────────────────────────────────────
    // Stamped at build time (see vite.config.js). Unstamped in dev: the worker does nothing there (the dev server sends the headers itself).
    const VERSION = '4f235708c7121a9d';
    const DEV = VERSION.startsWith('__');
    const APP_PREFIX = 'dsa-app-';
    const APP_CACHE = APP_PREFIX + VERSION;
    const RUNTIME_PREFIX = 'dsa-runtime-';
    const RUNTIME_CACHE = RUNTIME_PREFIX + 'ac5cadb340b066d2';   // stamped: a changed compiler or Pyodide gets a fresh cache
    const MONACO_HOST = 'cdn.jsdelivr.net';
    const MONACO_PATH = '/npm/monaco-editor@';

    self.addEventListener('install', (event) => {
      // Cache the build's files. A failure (offline, one bad file) must not block the worker: it still adds headers.
      if (!DEV) event.waitUntil(precache().catch((err) => console.warn('[coi-sw] precache failed:', err)));
      // First visit: nothing to replace, so take over at once. An update waits for SKIP_WAITING.
      if (!self.registration.active) self.skipWaiting();
    });

    self.addEventListener('activate', (event) => {
      event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter((n) => (n.startsWith(APP_PREFIX) && n !== APP_CACHE) || (n.startsWith(RUNTIME_PREFIX) && n !== RUNTIME_CACHE)).map((n) => caches.delete(n)));
        await self.clients.claim();
      })());
    });

    self.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
    });

    async function precache() {
      const res = await fetch('/sw-precache.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('sw-precache.json ' + res.status);
      const list = await res.json();
      const cache = await caches.open(APP_CACHE);
      await Promise.all(list.files.map(async (path) => {
        const r = await fetch(path, { cache: 'reload' });
        if (!r.ok) throw new Error(path + ' ' + r.status);
        await cache.put(path, r);
      }));
    }

    // Same header rewrite as ever: every response leaves the worker with COOP/COEP.
    function withCoi(response) {
      // Opaque or error responses: pass through untouched
      if (!response || response.status === 0 || response.type === 'opaque') return response;
      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
      return new Response(response.body, {
        status:     response.status,
        statusText: response.statusText,
        headers,
      });
    }

    async function network(request) {
      return withCoi(await fetch(request));
    }

    // Serve from a cache, else go to the network and keep a good answer.
    async function cacheFirst(request, cacheName, key) {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(key || request);
      if (hit) return withCoi(hit);
      const res = await fetch(request);
      if (res.ok && res.status === 200) cache.put(key || request, res.clone()).catch(() => {});
      return withCoi(res);
    }

    // Monaco comes from a CDN as no-cors script tags (opaque). Fetch it as CORS instead so the cache holds a real response.
    async function monaco(request) {
      const cache = await caches.open(RUNTIME_CACHE);
      const hit = await cache.match(request.url);
      if (hit) return hit;
      const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
      if (res.ok) cache.put(request.url, res.clone()).catch(() => {});
      return res;
    }

    // Network first. If the network has not answered in 4 s, serve the cached page; the fetch carries on and
    // refreshes the cache for next time.
    async function navigation(request) {
      const cachedPage = async () => {
        const cached = await caches.match('/index.html', { cacheName: APP_CACHE });
        return cached ? withCoi(cached) : null;
      };
      const net = fetch(request).then((res) => {
        if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
          const copy = res.clone();   // clone before the body is handed on
          caches.open(APP_CACHE).then((c) => c.put('/index.html', copy)).catch(() => {});
        }
        return withCoi(res);
      });
      let timer;
      const slow = new Promise((resolve) => { timer = setTimeout(async () => resolve(await cachedPage()), 4000); });
      try {
        const first = await Promise.race([net, slow]);
        if (first) return first;
        return await net;   // nothing cached yet: keep waiting for the network
      } catch (err) {
        const cached = await cachedPage();
        if (cached) return cached;
        throw err;
      } finally {
        clearTimeout(timer);
        net.catch(() => {});
      }
    }

    async function appFile(request, url) {
      // Precached files (icons, favicon, this worker) are answered from the build's cache when present.
      const cached = await caches.match(url.pathname, { cacheName: APP_CACHE });
      return cached ? withCoi(cached) : network(request);
    }

    function route(request) {
      const url = new URL(request.url);
      if (!DEV && request.method === 'GET') {
        if (url.hostname === MONACO_HOST && url.pathname.startsWith(MONACO_PATH)) return monaco(request);
        if (url.origin === self.location.origin) {
          if (request.mode === 'navigate') return navigation(request);
          const p = url.pathname;
          if (p.startsWith('/assets/')) return cacheFirst(request, APP_CACHE, p);
          if (p.startsWith('/wasm-clang/') || p.startsWith('/node_modules/pyodide/')) return cacheFirst(request, RUNTIME_CACHE, p);
          if (p !== '/sw-precache.json') return appFile(request, url);
        }
      }
      return network(request);
    }

    self.addEventListener('fetch', (event) => {
      // Dev (unstamped): the dev server already sends COOP/COEP, so stay out of the way entirely.
      if (DEV) return;
      // Avoid touching opaque same-origin-only cached requests
      if (
        event.request.cache === 'only-if-cached' &&
        event.request.mode !== 'same-origin'
      ) return;

      event.respondWith(
        route(event.request).catch((err) => {
          console.error('[coi-sw] fetch failed:', err);
          return Response.error();
        })
      );
    });

  } else {
    // ── Main thread context ─────────────────────────────────────────────────
    if (!window.isSecureContext) {
      console.warn('[coi-sw] Requires a secure context (HTTPS). Skipping.');
      return;
    }

    if (!('serviceWorker' in navigator)) {
      console.warn('[coi-sw] Service workers not supported. SharedArrayBuffer may be unavailable.');
      return;
    }

    // Reload to get under the worker's control, at most once every 10 s: never a loop, even offline or unisolated.
    const reload = () => {
      try {
        const last = Number(sessionStorage.getItem('coi-reloaded') || 0);
        if (Date.now() - last < 10000) return;
        sessionStorage.setItem('coi-reloaded', String(Date.now()));
      } catch (e) { /* storage blocked: reload once below, the worker will be in control next time */ }
      window.location.reload();
    };

    // Register the service worker (this same file)
    const swUrl = '/coi-serviceworker.js';
    navigator.serviceWorker.register(swUrl).then((reg) => {
      // SW already active and controlling, or the page is already isolated (the host sends the headers): nothing else to do.
      // The worker is registered either way: it is also the offline cache.
      if (navigator.serviceWorker.controller || self.crossOriginIsolated) return;

      // Reload once the newly-installed SW activates so it can take control
      const onState = (e) => { if (e.target.state === 'activated') reload(); };
      if (reg.installing) {
        reg.installing.addEventListener('statechange', onState);
      } else if (reg.waiting) {
        reg.waiting.addEventListener('statechange', onState);
      } else if (reg.active) {
        reload();
      }
    }).catch((err) => {
      console.error('[coi-sw] Registration failed:', err);
    });
  }
})();
