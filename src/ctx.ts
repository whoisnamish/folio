import { createContext, useContext } from "react";
import type { Account, Category, Txn, User } from "./api.ts";

export type Tab = "home" | "activity" | "plan" | "invest" | "statements" | "cards" | "settings";
export interface AppCtx {
  user: User; setUser: (u: User | null) => void;
  /** Bumped after any change so screens reload their data. */
  version: number; refresh: () => void;
  accounts: Account[]; categories: Category[];
  go: (tab: Tab) => void;
  /** The current tab (the tour navigates between them). */
  tab: Tab;
  /** Replay the guided tour (Settings). */
  startTour: () => void;
  openTxn: (t: Txn | "new" | "new-income" | "new-transfer") => void;
  /** Card/account detail sheet: the card, its month and its transactions. */
  openCard: (a: Account) => void;
  openImport: (text?: string) => void;
  /** "Add expense": bank message first, manual entry offered below it. */
  addExpense: () => void;
  openAccount: (a: Account | "new") => void;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);
