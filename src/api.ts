import { keep, wipe } from "./saved.ts";

/** Thin fetch wrapper. All state-changing requests carry the X-Folio header the server requires. */
export class ApiError extends Error { constructor(message: string, public status: number, public data: any) { super(message); } }

/** The phone's own time zone, so "today" on the server is the person's today. */
export const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } })();
type Raw = { ok: boolean; status: number; data: any };
const send = (path: string, method: string, body?: unknown): Promise<Raw> =>
  fetch(`/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Tz": TZ },
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new ApiError(navigator.onLine === false ? "You're offline. Try again when you're connected." : "Couldn't reach Folio. Check your connection and try again.", 0, {}); }).then(async (res) => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }));

/** GETs started before the app rendered (see prefetch), each handed out once. */
const early = new Map<string, Promise<Raw>>();
/** Identical GETs in flight at the same moment share one request. */
const inflight = new Map<string, Promise<Raw>>();

/**
 * Starts the first screen's GETs immediately, in parallel with the session check, instead of after
 * it: saves a full round trip to the server on every launch. Unused ones are dropped after 10 s.
 */
export function prefetch(paths: string[]) {
  for (const p of paths) if (!early.has(p)) early.set(p, send(p, "GET").catch(() => ({ ok: false, status: 0, data: {} })));
  setTimeout(() => early.clear(), 10_000);
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? (opts.body ? "POST" : "GET");
  let r: Raw;
  if (method === "GET") {
    const pre = early.get(path);
    if (pre) { early.delete(path); r = await pre; }
    if (!pre || r!.status === 0) {
      let f = inflight.get(path);
      if (!f) { f = send(path, "GET"); inflight.set(path, f); f.finally(() => inflight.delete(path)); }
      r = await f;
    }
  } else r = await send(path, method, opts.body);
  if (r!.status === 401 || (method !== "GET" && (path.startsWith("/auth") || (path === "/me" && method === "DELETE")))) wipe();
  else if (r!.ok && (method === "GET" || (path === "/me" && r!.data?.user))) keep(path, r!.data);
  if (!r!.ok) {
    if (r!.status === 401 && !path.startsWith("/auth")) window.dispatchEvent(new Event("folio:signed-out"));
    throw new ApiError(r!.data.error ?? "Something went wrong.", r!.status, r!.data);
  }
  return r!.data as T;
}

import type { Focus, GoalKind, Pay } from "../shared/focus.ts";
import type { News } from "../shared/releases.ts";
export interface User { id: number; email: string; name: string; baseCurrency: string; monthlyBudgetMinor: number | null; alertThreshold: number; lastReviewedAt: string; hasIngestToken: boolean; onboarded: boolean; tourStep: number;
  avatar?: string | null; /** Reading unknown messages with AI; null when the server doesn't offer it. */ smart?: boolean | null; accent: string; marketSymbols: string[]; notify: Record<"budget" | "scholarship" | "card" | "transactions" | "daily" | "weekly" | "investing" | "updates" | "quiet", boolean>; news?: News | null; profile: { goals?: string[]; incomes?: string[]; problems?: string[]; spendMinor?: number; focus?: Focus; places?: string[]; goalKind?: GoalKind; pay?: Pay; setupStep?: number; setupDone?: boolean; gesturesSeen?: boolean; cardName?: string; newsSeen?: string } }
export interface Account { id: number; kind: string; bank: string | null; name: string; cardType: string | null; last4: string | null; currency: string; balanceMinor: number | null; balanceAsOf: string | null; balanceSource: string | null; theme: string;
  /** What the card shows under its balance. */ cardLine?: "auto" | "cycle" | "topup" | "updated"; statementDay?: number | null; dueDay?: number | null; lastTopup?: string | null; /** When the card runs out, "08/29". */ expiry?: string | null }
export interface Category { id: number; key: string | null; name: string; icon: string; slot: number; kind: string; budgetMinor: number | null }
export interface Txn {
  id: number; type: "expense" | "income" | "refund" | "transfer"; amountMinor: number; currency: string; date: string; time: string | null; tz: string | null; dateInferred: boolean;
  merchant: string; rawDescriptor: string | null; categoryId: number | null; categoryKey: string | null; categoryName: string | null; categoryIcon: string | null; categorySlot: number | null; subcategory: string | null;
  accountId: number | null; accountName: string | null; last4: string | null; accountCurrency?: string | null; transferCurrency?: string | null; /** A foreign amount in the money of the account it left, or reached; null when no rate is known. */ accountMinor?: number | null; transferMinor?: number | null; transferAccountId: number | null; transferName: string | null; paymentMethod: string | null;
  note: string | null; source: string; needsReview: boolean; createdAt: string; isNew: boolean; recurring: boolean; rawSms: string | null; incomeLinked: boolean;
  /** Shared with friends: the split, and how much of the amount is theirs. */ splitId?: number | null; sharedMinor?: number;
}
