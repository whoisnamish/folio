import { createContext, useContext } from "react";
import type { Account, Category, Txn, User } from "./api.ts";

export type Tab = "home" | "activity" | "plan" | "invest" | "statements" | "cards" | "settings" | "market";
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
  /** A transaction's details (or straight to editing, or a new one copied from it), or the add screen. */
  openTxn: (t: Txn | "new" | "new-income" | "new-transfer", how?: { edit?: boolean; copy?: boolean }) => void;
  /** Card/account detail sheet: the card, its month and its transactions. */
  openCard: (a: Account) => void;
  /** The bell: what needs attention and what was added lately. */
  openBell: () => void;
  /** Search across transactions, cards, shares and actions. */
  openSearch: () => void;
  openImport: (text?: string) => void;
  /** The add screen: amount first, everything on one page. */
  addExpense: () => void;
  openAccount: (a: Account | "new") => void;
}
export const Ctx = createContext<AppCtx>(null as any);
export const useApp = () => useContext(Ctx);
