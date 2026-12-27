/** Kept on the device too, so an update that was seen without a connection isn't shown again. */
const KEY = "folio-news-seen";
export const newsWasSeen = (user: number, id: string) => { try { return (localStorage.getItem(KEY) ?? "") >= `${user}:${id}` && localStorage.getItem(KEY)!.startsWith(`${user}:`); } catch { return false; } };
export const newsSeen = (user: number, id: string) => { try { localStorage.setItem(KEY, `${user}:${id}`); } catch { /* storage off */ } };
