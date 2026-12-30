import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReceipt } from "../shared/receipt.ts";

// Every receipt here is made up. The lines are as the reader gives them: side by side means two spaces between.
const NEAR = "2026-12-30", read = (s: string, base = "JPY", mine: string[] = []) => parseReceipt(s.split("\n"), NEAR, base, mine);
const pick = (r: any, ...k: string[]) => k.map((x) => r[x]);

test("a convenience store in Japan, paid with cash", () => {
  const r = read("セブン-イレブン\n千代田見本町店\n東京都千代田区見本町1-2-3\n電話03-0000-0000\n2026年12月28日（月）18:42責012\n【領収書】\n手巻おにぎり鮭  *150\nレジ袋  5\n小計(税抜8%)  ￥508\n消费税等（8%)  ￥40\n小計(税抜10%）  ￥5\n合計  ￥553\nお預り  ￥1,003\nお釣  ￥450");
  assert.deepEqual(pick(r, "shop", "amount", "currency", "date", "time", "paid", "sure"), ["7-Eleven", "553", "JPY", "2026-12-28", "18:42", "cash", true]);
  assert.ok(r.others.includes("1003") && !r.others.includes("553"));
});
test("an Indian restaurant bill: the grand total, not the subtotal, the cash or the pin code", () => {
  const r = read("SAMPLE BHAVAN\nPure Veg Restaurant\n12,MG Road, Bengaluru 560001\nGSTIN:29ABCDE0000F1Z5\nBill No: 4417  Date: 05/12/2026\nTime:20:31  Table:7\nMasala Dosa 2 × 95.00  190.00\nSub Total  270.00\nCGST @2.5%  6.75\nSGST @2.5%  6.75\nRound Off  0.50\nGrand Total  ≠284.00\nCash  Change  500.00\n216.00");
  assert.deepEqual(pick(r, "shop", "amount", "currency", "date", "time", "category", "sure"), ["SAMPLE BHAVAN", "284.00", "INR", "2026-12-05", "20:31", "food", true]);
  assert.ok(!r.others.includes("560001"));
});
test("an American date is month first, and the dollar is the person's own", () => {
  const s = "Corner Example Cafe\n12/04/2026  9:07 PM\nSubtotal  $8.25\nTax  $0.73\nTOTAL  $8.98\nVISA ****4242  $8.98";
  assert.deepEqual(pick(read(s), "amount", "currency", "date", "time", "paid", "last4"), ["8.98", "USD", "2026-12-04", "21:07", "card", "4242"]);
  assert.deepEqual(pick(read(s, "JPY", ["SGD"]), "currency", "date"), ["SGD", "2026-04-12"]);
});
test("a total cut off from its amount, a count beside it, and tax already inside", () => {
  assert.equal(read("見本食堂\n2026/12/20 12:15\n合計  3点\n￥1,890\n(内消費税等 ￥171)\n現金  ￥2,000\nおつり  ￥110").amount, "1890");
  assert.equal(read("見本食堂\n合計 3点  ￥1,890\n(内消費税等 ￥171)\nクレジット  ￥1,890").amount, "1890");
  assert.equal(read("見本食堂\n合計(税込)  1,890円").amount, "1890");
  assert.equal(read("SAMPLE NOODLES\nTOTAL  JPY1,440").amount, "1440");
  assert.equal(read("SHOP TEST\nTotal Items 4\nTotal Qty 6\nTotal Savings Rs. 45.00\nTotal  Rs. 1,20,450.00\nTotal GST 18.00", "INR").amount, "120450.00");
});
test("the era's year, a two digit year, and a date that can't be", () => {
  assert.equal(read("見本店\n令和8年12月 3日\n合計 ¥500").date, "2026-12-03");
  assert.equal(read("見本店\n26/12/03 10:11\n合計 ¥500").date, "2026-12-03");
  assert.equal(read("見本店\n2027年11月30日\n合計 ¥500").date, undefined);
  assert.equal(read("SAMPLE STORES\nBest before 12/2029\nTotal ₹50").date, undefined);
  assert.equal(read("SAMPLE STORES\n05-Dec-26\nTotal ₹50").date, "2026-12-05");
});
test("no total anywhere: a guess, marked to check, with the rest to choose from", () => {
  const r = read("見本マート\nりんご  ￥120\nみかん  ￥380");
  assert.deepEqual([r.amount, r.sure, r.others], ["380", false, ["120"]]);
  const cash = read("見本マート\nりんご  ￥120\nお預り  ￥1,000\nお釣  ￥880"); assert.equal(cash.amount, "120");
});
test("nothing on it is money: nothing is made up", () => {
  const r = read("Hello there\nA photo of a cat"); assert.equal(r.amount, undefined); assert.equal(r.sure, false);
  assert.equal(read("").shop, undefined); assert.equal(read("合計").amount, undefined);
});
test("a yen amount with decimals, or a phone number, is never the total", () => {
  const r = read("見本店\nTEL 03-0000-0000\n合計 ¥1,200\n登録番号 T1234567890123"); assert.equal(r.amount, "1200"); assert.deepEqual(r.others, []);
});
test("it says where each thing stands, and what proves the total", () => {
  const r = read("見本食堂\n2026/12/20 12:15\n醤油ラーメン  980\n合計  ￥980\n現金  ￥1,000\nおつり  ￥20");
  assert.deepEqual(r.at, { shop: 0, date: 1, amount: 3 }); assert.deepEqual(r.proof, { paid: "1000", change: "20" }); assert.equal(r.category, "food");
});
test("the same sum beside how it was paid proves the total", () => {
  const r = read("SAMPLE STORES\n18/12/2026 10:15\nItem  1,500.00\nItem  1,543.00\nTotal  ₹3,043.00\nUPI  3043.00"); assert.deepEqual(pick(r, "amount", "sure", "paid"), ["3043.00", true, "card"]);
});
