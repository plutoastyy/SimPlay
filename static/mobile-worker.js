const offlinePage = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SimPlay</title><body style="background:#141414;color:#eee;font:16px system-ui;margin:2rem">
<h1>SimPlay</h1><p>副屏连接已断开。请在电脑上打开 SimPlay，并确认手机与电脑连接同一局域网。</p>
<p><a href="/" style="color:#ddd">重新连接</a></p></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== '/') return;
  event.respondWith(fetch(event.request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })));
});
