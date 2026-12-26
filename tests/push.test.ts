/** Turning notifications off, or signing out, stays that way on this device. The browser is made up. */
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map<string, string>(), calls: string[] = [];
let sub: any = null;
const make = () => ({ endpoint: "https://push.example.com/abc", options: {}, toJSON() { return { endpoint: this.endpoint }; }, async unsubscribe() { sub = null; return true; } });
const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => (sub = make()) } };
const define = (k: string, v: unknown) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
define("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
define("navigator", { userAgent: "Test", platform: "Test", maxTouchPoints: 0, onLine: true, serviceWorker: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) } });
define("window", globalThis);
define("PushManager", class {});
define("Notification", { permission: "granted", requestPermission: async () => "granted" });
define("matchMedia", () => ({ matches: false }));
define("fetch", async (url: string) => { calls.push(url); return new Response(JSON.stringify(url.endsWith("/push/key") ? { publicKey: "AAAA" } : { ok: true }), { headers: { "Content-Type": "application/json" } }); });

test("off stays off at the next launch; signing out drops this device without choosing 'off'", async () => {
  const push = await import("../src/ui/push.ts") as any;
  await push.enablePush(); assert.ok(sub);
  await push.disablePush(); assert.equal(sub, null);
  calls.length = 0;
  assert.equal(await push.syncPush(), null, "not turned back on behind the person's back");
  assert.equal(calls.includes("/api/push/subscribe"), false);
  await push.enablePush(); assert.ok(sub);
  await push.forgetPush(); assert.equal(sub, null); assert.ok(calls.includes("/api/push/unsubscribe"));
  assert.ok(await push.syncPush(), "signing in again picks up where they left off");
});
