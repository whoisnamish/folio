import { createContext, useContext } from "react";
import type { Account, Category, Txn, User } from "./api.ts";
import type { SplitOf } from "./screens/Split.tsx";

export type Tab = "home" | "activity" | "plan" | "invest" | "statements" | "cards" | "settings" | "market" | "ahead" | "friends";
export interface AppCtx {
  user: User; setUser: (u: User | null) => void;
  /** Bumped after any change so screens reload their data. */
  version: number; refresh: () => void;
  accounts: Account[]; categories: Category[];
  go: (tab: Tab) => void;
  /** Replay the guided tour (Settings). */
  startTour: () => void;
  /** A transaction's details (or straight to editing, or a new one copied from it), or the add screen. */
  openTxn: (t: Txn | "new" | "new-income" | "new-transfer", how?: { edit?: boolean; copy?: boolean }) => void;
  /** Card/account detail sheet: the card, its month and its transactions. */
  openCard: (a: Account) => void;
  openImport: (text?: string) => void;
  /** The add screen: amount first, everything on one page. */
  addExpense: (split?: boolean) => void;
  openAccount: (a: Account | "new") => void;
  openDesign: () => void;
  /** The coin: share a payment out, or see who has paid. */
  openSplit: (s: SplitOf) => void;
  /** The card of a month that has ended ("2026-12"). */
  openMonth: (month: string) => void;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);
