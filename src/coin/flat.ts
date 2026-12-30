/** The same split with no 3D: for a device whose graphics are off. The screen shows a list; this only keeps the amounts and who has paid. */
import type { Coin, CoinOptions, Person, Scene } from "./coin.ts";
import { Shares, YOU } from "./shares.ts";

export function makeFlat(o: Pick<CoinOptions, "total" | "people" | "onChange">): Coin {
  const all: (Person & { amt: number })[] = [{ id: YOU, name: "You", slot: null, amt: 0 }], shares = new Shares<(typeof all)[0]>(o.total), find = (id: number) => all.find((p) => p.id === id), say = () => o.onChange(null);
  const people = (list: Person[]) => { for (const w of list) { const p = find(w.id); if (p) p.name = w.name; else all.push({ ...w, amt: 0 }); } };
  shares.inn = [all[0]]; shares.even(); people(o.people);
  const nothing = () => {};
  return {
    shares, people, find,
    join(id: number) { const p = find(id); if (p) { shares.join(p); say(); } }, leave(id: number) { const p = find(id); if (p && id !== YOU) { shares.leave(p); say(); } },
    even() { shares.even(); say(); }, type(id: number, minor: number) { const p = find(id); if (p) { shares.type(p, minor); say(); } },
    load(parts: { id: number; amt: number }[], equal: boolean, _next: Scene) { shares.load(parts.map((x) => ({ p: find(x.id)!, amt: x.amt })).filter((x) => x.p), equal); say(); },
    show: nothing, pick: nothing, fly: nothing, paid: nothing, unpaid: nothing, turnGold: nothing, dark: nothing, typing: nothing, size: nothing, dispose: nothing,
  } as unknown as Coin;
}
