/*
 * Folio's service worker. Two jobs:
 *   notifications: shows them, even when Folio is closed, and opens the right screen when one is tapped;
 *   opening fast: keeps the app itself (its page and code) on the device, so opening it doesn't wait for the network.
 * Money is never kept here: requests to /api always go to the server.
 */
const SHELL = "folio-shell", ASSETS = "folio-assets", MOST = 180;
const page = () => fetch("/", { cache: "no-cache" });
const parts = (html) => [...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g) || [])];

/** Tells every open Folio which build is newest, so one that is older can move to it (src/ui/newest.ts). */
async function tell(html) {
  for (const w of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) w.postMessage({ type: "folio-build", files: parts(html) });
}
self.addEventListener("message", (e) => { if (e.data && e.data.type === "folio-check") e.waitUntil(update().catch(() => {})); });

/** Fetches the newest page and its code together, and only then swaps it in: never a page whose code is missing. */
async function update() {
  const res = await page();
  if (!res.ok) return;
  const shell = await caches.open(SHELL), old = await shell.match("/"), html = await res.clone().text();
  if (old && (await old.text()) === html) return tell(html);
  const assets = await caches.open(ASSETS);
  await Promise.all(parts(html).map(async (u) => { if (!(await assets.match(u))) await assets.add(u); }));
  await shell.put("/", res);
  await tell(html);
  const keys = await assets.keys(); // oldest first
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST)).map((k) => assets.delete(k)));
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  // Where the browser can, requests to the server skip this file altogether: one sent as Folio closes must not wait for it.
  if (e.addRoutes) e.waitUntil(e.addRoutes({ condition: { urlPattern: new URLPattern({ pathname: "/api/*" }) }, source: "network" }).catch(() => {}));
  e.waitUntil(update().catch(() => {}));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api")) return;
  if (r.mode === "navigate") {
    if (url.pathname !== "/") return;
    e.respondWith(caches.open(SHELL).then((c) => c.match("/")).then((hit) => {
      if (!hit) return fetch(r);
      e.waitUntil(update().catch(() => {})); // ready for the next time
      return hit;
    }));
  } else if (url.pathname.startsWith("/assets/")) { // named after their contents, so a copy is never out of date
    e.respondWith(caches.open(ASSETS).then(async (c) => {
      const hit = await c.match(r); if (hit) return hit;
      const res = await fetch(r);
      if (res.ok && res.type === "basic") e.waitUntil(c.put(r, res.clone()).catch(() => {}));
      return res;
    }));
  } else if (url.pathname === "/theme-init.js") {
    e.respondWith(caches.open(SHELL).then(async (c) => {
      const hit = await c.match(r), net = fetch(r).then((res) => { if (res.ok) e.waitUntil(c.put(r, res.clone())); return res; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    }));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "Folio", body: event.data ? event.data.text() : "" }; }
  const accent = /^[a-z]+$/.test(data.accent || "") ? data.accent : "folio";
  if (data.kind === "updates") event.waitUntil(update().catch(() => {})); // the new version is ready when they tap
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || "Folio", {
      body: data.body || "",
      icon: `/icons/${accent}-192.png`,
      badge: `/icons/${accent}-192.png`,
      tag: data.tag,
      // Android: a short double pulse, like a success haptic (iPhone uses its own notification haptic).
      vibrate: [12, 70, 20],
      data: { url: data.url || "/" },
    });
    // Folio is open: tell it, so it can refresh and play a haptic with the new data on screen.
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) w.postMessage({ type: "folio-push", title: data.title || "Folio", body: data.body || "", kind: data.kind || "", url: data.url || "/" });
  })());
});

// The browser replaced this device's subscription (keys rotated or it expired): register the new one.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    try {
      const old = event.oldSubscription;
      const key = old && old.options && old.options.applicationServerKey;
      const sub = event.newSubscription || (key ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null);
      if (!sub) return;
      await fetch("/api/push/subscribe", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-Folio": "1" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
    } catch { /* the app re-registers on its next launch */ }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) { if ("focus" in w) { await w.focus(); if ("navigate" in w) await w.navigate(url).catch(() => {}); return; } }
    await self.clients.openWindow(url);
  })());
});
