self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

const appRoot = new URL(self.registration.scope);
const homePaths = new Set([appRoot.pathname, new URL("index.html", appRoot).pathname]);

// Only the home navigation has a fallback. Account pages, files and APIs go to the network as usual.
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== appRoot.origin || url.search || !homePaths.has(url.pathname)) return;
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(`<!doctype html>
<html lang="ar" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#101a2c"><title>انقطع الاتصال | MedStep</title>
<style>
body{font:1rem/1.7 system-ui,sans-serif;margin:0;padding:24px;background:#f7f6f1;color:#1a2b25;min-height:100svh;display:grid;place-items:center;box-sizing:border-box}
main{max-width:31rem;background:#fff;padding:28px;border:1px solid #d4e0da;border-radius:18px}h1{margin:0;color:#075b4a}a{display:inline-block;padding:9px 16px;border-radius:10px;background:#075b4a;color:#fff;text-decoration:none;font-weight:700}
</style></head><body><main><h1>انقطع الاتصال</h1>
<p>اتصل بالإنترنت لفتح مساحة الدراسة في MedStep.</p><a href="./">إعادة المحاولة</a>
</main></body></html>`, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
    }
  })));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) return client.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow("./");
  })());
});
