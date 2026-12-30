/* הבנתי service worker (M22): phone notifications for new chat messages, and nothing else.
   No fetch handler and no cache: pages and files load exactly as before.
   The push carries { title, body, url, tag } and never the message text. */
'use strict';

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

const APPLE = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent || '');

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = data.title || 'הבנתי';
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  event.waitUntil((async () => {
    // Someone already looking at this very conversation does not need a notification. Apple devices always get one,
    // because Safari stops a subscription that receives pushes without showing anything.
    if (!APPLE) {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const here = open.some((c) => c.visibilityState === 'visible' && c.focused && new URL(c.url).pathname === url);
      if (here) return;
    }
    await self.registration.showNotification(title, {
      body: data.body || 'הודעה חדשה',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'chat',
      renotify: true,
      lang: 'he',
      dir: 'rtl',
      data: { url },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (same) {
      await same.focus();
      if ('navigate' in same) { try { await same.navigate(url); return; } catch (e) { /* falls through */ } }
      same.postMessage({ type: 'open', url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
