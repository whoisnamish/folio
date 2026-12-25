/** Bank messages and Apple Wallet amounts the test customers got wrong. Every shop, number and name is made up. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { maskCards, messagesFromFile, parseSms, splitMessages } from "../shared/sms.js";
import { formatMoney, toMinor } from "../shared/money.js";
import { merchantKey } from "../shared/merchants.js";

const p = (s: string) => parseSms(s, "2026-12-24");

test("a payment that didn't go through is never spending, and never sets a balance", () => {
  for (const m of [
    "Transaction of Rs.750.00 on your SBI Credit Card ending 1234 at PAPER PLANE BOOKS on 18-12-26 was not successful.",
    "INR 620.00 spent on card XX1234 at MOON BAKERY on 18-12-26 could not be completed.",
    "Your payment of Rs 430.00 to GREEN CART STORE from A/c XX1234 has been rejected.",
    "We couldn't process your payment of INR 300.00 to TEA STALL. No money was debited.",
    "INR 900.00 at MOON BAKERY on card XX1234 not approved. Avl Bal INR 120.00",
  ]) assert.equal(p(m).class, "failed", m);
});

test("a passcode is a passcode, even without the word OTP; a safety line in a real alert is not", () => {
  for (const m of [
    "Use 482913 to authorise your payment of Rs 999.00 to SILVER MART from card XX1234. Never share this code. -HDFC Bank",
    "482913 is the code for your purchase of JPY 5,000 at SILVER MART using card XX1234. Valid for 5 minutes.",
    "認証コード 482913 ご利用金額 5,000円",
  ]) assert.equal(p(m).class, "otp", m);
  assert.equal(p("INR 250.00 spent on HDFC Bank Card XX1234 at MOON BAKERY on 18-12-26. Never share your OTP or CVV with anyone.").class, "transaction");
});

test("Indian banks: State Bank without a currency, ICICI and Axis UPI, HDFC without the Xs", () => {
  let r = p("Dear UPI user A/C X1234 debited by 120.0 on date 05Oct26 trf to TEA STALL Refno 111122223333. If not u? call 1800 -SBI");
  assert.deepEqual([r.class, r.type, r.amountMinor, r.currency, r.date, r.last4, r.ref, r.rawMerchant], ["transaction", "expense", 12000, "INR", "2026-10-05", "1234", "111122223333", "TEA STALL"]);
  r = p("ICICI Bank Acct XX123 debited for Rs 499.00 on 05-Dec-26; MOON BAKERY credited. UPI:111122223333. Call 1800 for dispute.");
  assert.deepEqual([r.type, r.amountMinor, r.last4, r.rawMerchant, r.bank], ["expense", 49900, "123", "MOON BAKERY", "ICICI Bank"]);
  r = p("INR 120.00 debited A/c no. XX1234 05-12-26, 10:11:12 UPI/P2M/111122223333/MOON BAKERY Not you? SMS BLOCKUPI - Axis Bank");
  assert.deepEqual([r.amountMinor, r.rawMerchant, r.last4, r.bank], [12000, "MOON BAKERY", "1234", "Axis Bank"]);
  r = p("Spent Rs.300 On HDFC Bank Card 1234 At MOON BAKERY On 2026-12-05:10:11:12");
  assert.deepEqual([r.last4, r.rawMerchant, r.date], ["1234", "MOON BAKERY", "2026-12-05"]);
});

test("refunds and reversals keep the shop's name", () => {
  let r = p("Refund of Rs.499.00 from SUNRISE PHARMA has been credited to your HDFC Bank Card XX1234 on 24-12-26.");
  assert.deepEqual([r.type, r.rawMerchant], ["refund", "SUNRISE PHARMA"]);
  r = p("Reversal: transaction of INR 2,340.00 at SILVER MART on ICICI Bank Card XX1234 dated 19-Dec-26 has been reversed.");
  assert.deepEqual([r.type, r.rawMerchant], ["refund", "SILVER MART"]);
});

test("Japanese card notices are read, however they are laid out", () => {
  let r = p("■利用日: 2026/12/23\n■利用先: さくら商店\n■利用金額: 3,480 円");
  assert.deepEqual([r.class, r.type, r.amountMinor, r.currency, r.date, r.rawMerchant], ["transaction", "expense", 3480, "JPY", "2026-12-23", "さくら商店"]);
  r = p("2026/12/22 12:10 ひまわり食堂 ¥950\nカード下4桁 1234");
  assert.deepEqual([r.type, r.amountMinor, r.date, r.time, r.rawMerchant, r.last4], ["expense", 950, "2026-12-22", "12:10:00", "ひまわり食堂", "1234"]);
  r = p("カードご利用: 2026/12/21 JPY 2,000 ご利用先: ANYTIME CAFE");
  assert.deepEqual([r.amountMinor, r.rawMerchant], [2000, "ANYTIME CAFE"]);
  r = p("ご利用日：２０２６年１２月２０日 ご利用先：さくら商店 ご利用金額：１，２００円");
  assert.deepEqual([r.amountMinor, r.date, r.rawMerchant], [1200, "2026-12-20", "さくら商店"]);
  const mail = "お客様\n\nカードのご利用のお知らせ\n\n◇利用日：2026/12/23 12:10\n◇利用先：さくら商店\n\n◇利用金額：3,480円\n\n◇利用日：2026/12/24 09:00\n◇利用先：ひまわり食堂\n◇利用金額：950円";
  const two = splitMessages(mail); assert.equal(two.length, 2);
  assert.deepEqual(two.map((x) => p(x).amountMinor), [3480, 950]); assert.deepEqual(two.map((x) => p(x).rawMerchant), ["さくら商店", "ひまわり食堂"]);
});

test("a full card number is never kept, and reference numbers are left alone", () => {
  const r = p("Card number 4111 1111 1111 1111: INR 55.00 spent at CARD TEST SHOP on 12-Dec-26.");
  assert.ok(!/4111/.test(r.raw), r.raw); assert.equal(r.last4, "1111"); assert.equal(r.amountMinor, 5500);
  assert.equal(maskCards("5555555555554444"), "XXXXXXXXXXXX4444");
  assert.equal(maskCards("Ref 111122223333"), "Ref 111122223333");
});

test("odd files and dates don't break the import", () => {
  assert.deepEqual(messagesFromFile("a.xml", '<smses><sms date="99999999999999999" body="hello" /></smses>'), [{ text: "hello", date: undefined }]);
});

test("amounts: a decimal comma is a decimal, rupees group in lakhs", () => {
  assert.equal(toMinor("12,50", "EUR"), 1250); assert.equal(toMinor("1.234,50", "EUR"), 123450); assert.equal(toMinor("1,234.50", "USD"), 123450);
  assert.equal(toMinor("1,52,345.67", "INR"), 15234567); assert.equal(toMinor("1,234", "JPY"), 1234); assert.equal(toMinor("12,50", "JPY"), null);
  assert.equal(formatMoney(15234567, "INR"), "₹1,52,345.67"); assert.equal(formatMoney(1234567, "JPY"), "¥1,234,567");
});

test("two shops that share a Latin word are still two shops", () => {
  assert.notEqual(merchantKey("ラーメン Bar"), merchantKey("焼肉 Bar")); assert.equal(merchantKey("MOON BAKERY PVT LTD"), "MOON BAKERY");
});
