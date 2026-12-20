/* ---------------------------------------------------------------------------
   Service worker

   - Precaches the built app (the list is written in at build time), so the app
     opens with no signal from the first visit after install.
   - Navigations go to the network first, so a deploy lands, and fall back to
     the cached shell offline.
   - Hashed /assets/* files are immutable: cache first.
   - Cross-origin traffic (Supabase) and /.netlify/ functions are never cached.
   - Web Push: capture.mjs and reminders.mjs send { title, body, url, tag,
     badge }. A push must always show a notification, or browsers revoke it.
   --------------------------------------------------------------------------- */

const BUILD = '__BUILD_ID__';
const CACHE = 'expenses-' + BUILD;
const PRECACHE = self.__PRECACHE__ || ['/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('expenses-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for the update to apply when the person taps "Reload".
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/.netlify/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Only the app's own page may become the offline shell: opening
          // /manifest.webmanifest or an icon as a page must not replace it.
          if (res.ok && (res.headers.get('content-type') || '').startsWith('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((hit) => hit || new Response(
          '<!doctype html><meta name=viewport content="width=device-width"><title>Offline</title>' +
          '<body style="font-family:system-ui;background:#0b0d17;color:#e6e8f2;display:grid;place-items:center;height:100vh">' +
          '<p>You are offline. Reconnect and reopen Expenses.</p>',
          { headers: { 'Content-Type': 'text/html' } }))),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
    return;
  }

  // Everything else (icons, manifest): stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((hit) => {
      const live = fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || live;
    }),
  );
});

/* ------------------------------- push ------------------------------------ */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const jobs = [
    self.registration.showNotification(String(data.title || 'Expenses').slice(0, 120), {
      body: String(data.body || '').slice(0, 300),
      icon: '/icons/android-chrome-192x192.png',
      badge: '/icons/favicon-32x32.png',
      tag: String(data.tag || 'expenses'),
      renotify: Boolean(data.renotify),
      data: { url: typeof data.url === 'string' ? data.url : '/' },
    }),
  ];
  // The app icon's badge: the number of payments waiting for a note.
  if (typeof data.badge === 'number' && self.navigator && 'setAppBadge' in self.navigator) {
    jobs.push((data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => undefined));
  }
  event.waitUntil(Promise.all(jobs));
});

// Tapping a notification opens the app there, reusing an open window.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  // Only ever this app: an absolute URL in a payload must not open elsewhere.
  url = url.origin === self.location.origin ? url.href : self.location.origin + '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const app = all[0];
      if (!app) return self.clients.openWindow(url);
      return app.focus().then(() => ('navigate' in app ? app.navigate(url).catch(() => undefined) : undefined));
    }),
  );
});
