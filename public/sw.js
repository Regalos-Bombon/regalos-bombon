// Service worker de "Mi Tienda": recibe los avisos de pedidos nuevos y los muestra en el celular.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const title = d.title || '🎁 Regalos Bombón';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || 'Tiene un aviso nuevo',
    icon: '/icono-512.png',
    badge: '/icono-180.png',
    tag: d.tag || 'pedido',
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 120, 300, 120, 300],
    data: { url: d.url || '/panel#pedidos' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/panel#pedidos', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.includes('/panel')) { await w.focus(); w.postMessage({ abrir: 'pedidos' }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
