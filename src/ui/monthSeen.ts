/** The month's card comes once on every device, so what has been seen is kept on the device, for each person. */
const KEY = (user: number) => `folio-month-seen-${user}`;
export const monthWasSeen = (user: number, month: string) => { try { return (localStorage.getItem(KEY(user)) ?? "") >= month; } catch { return true; } }; // no storage: better never than every time
export const monthSeen = (user: number, month: string) => { try { localStorage.setItem(KEY(user), month); } catch { /* storage off */ } };
