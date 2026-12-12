/*
 * Folio service worker: shows push notifications (budget, payments, new transactions, daily summary)
 * even when Folio is closed, and opens the right screen when one is tapped. It caches nothing:
 * Folio always loads fresh from the server.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "Folio", body: event.data ? event.data.text() : "" }; }
  const accent = /^[a-z]+$/.test(data.accent || "") ? data.accent : "folio";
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
