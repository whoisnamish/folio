import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSms, splitMessages, SAMPLE_MESSAGES } from "../shared/sms.ts";
import { identifyMerchant } from "../shared/merchants.ts";
import { readFileSync } from "node:fs";
import { toMinor, formatMoney, convertMinor } from "../shared/money.ts";

test("ICICI forex card at NITORI", () => {
  const p = parseSms(SAMPLE_MESSAGES[0]);
  assert.equal(p.class, "transaction");
  assert.equal(p.type, "expense");
  assert.equal(p.amountMinor, 4779);
  assert.equal(p.currency, "JPY");
  assert.equal(p.date, "2026-10-03");
  assert.equal(p.time, undefined);
  assert.equal(p.bank, "ICICI Bank");
  assert.equal(p.instrument, "Forex Prepaid Card");
  assert.equal(p.last4, "4821");
  assert.equal(p.merchant?.name, "Nitori");
  assert.equal(p.merchant?.category, "shopping");
  assert.equal(p.merchant?.subcategory, "Home & Furniture");
  assert.equal(p.balanceMinor, 42756);
  assert.equal(p.balanceCurrency, "JPY");
  assert.equal(p.needsReview, false);
});

test("Axis compact alert: Uber trip", () => {
  const p = parseSms(SAMPLE_MESSAGES[1]);
  assert.equal(p.class, "transaction");
  assert.equal(p.amountMinor, 500);
  assert.equal(p.currency, "JPY");
  assert.equal(p.date, "2026-10-03");
  assert.equal(p.time, "17:03:00");
  assert.equal(p.tz, "IST");
  assert.equal(p.bank, "Axis Bank");
  assert.equal(p.instrument, "Card");
  assert.equal(p.last4, "3390");
  assert.equal(p.merchant?.name, "Uber");
  assert.equal(p.merchant?.category, "transport");
  assert.equal(p.balanceMinor, undefined, "no balance stated, none invented");
});

test("Axis compact alert: FamilyMart", () => {
  const p = parseSms(SAMPLE_MESSAGES[2]);
  assert.equal(p.amountMinor, 421);
  assert.equal(p.date, "2026-10-04");
  assert.equal(p.time, "17:02:40");
  assert.equal(p.merchant?.name, "FamilyMart");
  assert.equal(p.merchant?.category, "groceries");
});

test("Mobile Suica is a stored-value top-up, not a transport expense", () => {
  const p = parseSms(SAMPLE_MESSAGES[3]);
  assert.equal(p.class, "transaction");
  assert.equal(p.type, "transfer");
  assert.equal(p.amountMinor, 4000);
  assert.equal(p.date, "2026-10-05");
  assert.equal(p.time, "20:06:37");
  assert.equal(p.merchant?.kind, "topup");
  assert.equal(p.merchant?.wallet, "Mobile Suica");
  assert.notEqual(p.merchant?.category, "transport");
});

test("merchant dictionary examples", () => {
  assert.equal(identifyMerchant("STARBUCKS COFFEE SHIBUYA").category, "food");
  assert.equal(identifyMerchant("UBER *TRIP").category, "transport");
  assert.equal(identifyMerchant("UBER *EATS").category, "food");
  assert.equal(identifyMerchant("AMAZON.CO.JP").category, "shopping");
  assert.equal(identifyMerchant("AMZN Mktp JP").name, "Amazon");
  assert.equal(identifyMerchant("FAMILYMART").category, "groceries");
  assert.equal(identifyMerchant("FAMILY MART SHINJUKU 123456").name, "FamilyMart");
  assert.equal(identifyMerchant("SOME UNKNOWN SHOP").known, false);
});

test("OTPs, promotions, failures and reminders are ignored", () => {
  assert.equal(parseSms("123456 is your OTP for txn of INR 4,500.00 at AMAZON on card XX3390. Do not share it with anyone.").class, "otp");
  assert.equal(parseSms("Get up to 20% cashback up to Rs.500 on your Axis Bank Card! Offer valid till 31-Oct. T&C apply https://axis.bk/x").class, "promo");
  assert.equal(parseSms("Your transaction of JPY 900 on Axis Bank Card no. XX3390 at LAWSON was declined due to insufficient funds.").class, "failed");
  assert.equal(parseSms("Payment of INR 2,300.00 for your ICICI Bank Credit Card XX4821 is due on 15-Oct-2026.").class, "reminder");
  assert.equal(parseSms("Dear customer, your KYC needs updating.").class, "unknown");
});

test("balance-only notification creates no transaction but carries the balance", () => {
  const p = parseSms("Available balance on your ICICI Bank Forex Prepaid Card XX4821 is JPY 60,000.00 as on 06-Oct-2026.");
  assert.equal(p.class, "balance");
  assert.equal(p.amountMinor, undefined);
  assert.equal(p.balanceMinor, 60000);
  assert.equal(p.last4, "4821");
});

test("refunds and credits", () => {
  const r = parseSms("Refund of INR 499.00 has been credited to your HDFC Bank Credit Card XX4321 from AMAZON on 07-10-26.");
  assert.equal(r.type, "refund");
  assert.equal(r.amountMinor, 49900);
  assert.equal(r.merchant?.name, "Amazon");
  const c = parseSms("Your a/c XX1234 is credited with INR 10,000.00 on 05-10-26 by NEFT from JASSO SCHOLARSHIP. Avl Bal INR 12,345.67");
  assert.equal(c.type, "income");
  assert.equal(c.amountMinor, 1000000);
  assert.equal(c.balanceMinor, 1234567);
});

test("UPI debit that also mentions 'credited to'", () => {
  const p = parseSms("Rs.250.00 debited from A/c XX1234 on 03-10-26 and credited to swiggy@upi (UPI Ref No 627612345678).");
  assert.equal(p.type, "expense");
  assert.equal(p.amountMinor, 25000);
  assert.equal(p.currency, "INR");
  assert.equal(p.date, "2026-10-03");
});

test("message without a date uses the received date and is flagged", () => {
  const p = parseSms("INR 120.00 spent on Axis Bank Card XX3390 at STARBUCKS.", "2026-10-09");
  assert.equal(p.date, "2026-10-09");
  assert.equal(p.dateInferred, true);
  assert.equal(p.needsReview, true);
});

test("splitting pasted text", () => {
  assert.equal(splitMessages(SAMPLE_MESSAGES.join("\n")).length, 4);
  assert.equal(splitMessages("line one\nline two\n\nsecond message").length, 2);
  // One multi-line SMS whose later lines carry their own amounts stays one message.
  const axis = "Spent\nCard no. XX3390\nJPY 680\n25-11-26 08:41:10 IST\nSTARBUCKS COFFEE\nAvl Limit: INR 1,52,345.67\nNot you? Call 18001035577";
  assert.equal(splitMessages(axis).length, 1);
  assert.equal(splitMessages("JPY 680 using Axis Bank Credit Card no. XX3390 on 25-11-26 08:41:10 IST at\nSTARBUCKS COFFEE.\nAvl Limit: INR 1,52,345.67").length, 1);
  // Two of them pasted back to back (no blank line) are two messages.
  assert.equal(splitMessages(axis + "\n" + axis.replace("680", "1,240").replace("STARBUCKS COFFEE", "SUSHIRO")).length, 2);
});

test("money maths", () => {
  assert.equal(toMinor("4,779.00", "JPY"), 4779);
  assert.equal(toMinor("12.5", "INR"), 1250);
  assert.equal(toMinor("0.005", "USD"), 1);
  assert.equal(toMinor("abc", "USD"), null);
  assert.equal(formatMoney(42756, "JPY"), "¥42,756");
  assert.equal(formatMoney(-49900, "INR"), "−₹499.00");
  assert.equal(convertMinor(10000, "INR", "JPY", 1.8), 180);
});

// Sample October 2026 messages in the banks' real formats (line breaks, trailing "0.", cut-off names).
test("real Axis and ICICI alerts: every message is a transaction with the right merchant", () => {
  const msgs = splitMessages(readFileSync(new URL("./fixtures-sample-messages.txt", import.meta.url), "utf8"));
  assert.equal(msgs.length, 20);
  const got = msgs.map((m) => parseSms(m));
  for (const p of got) assert.equal(p.class, "transaction", p.raw);
  const names = got.map((p) => p.merchant?.name ?? null);
  assert.deepEqual(names, [
    "Don Quijote", "Mobile Suica", "7-Eleven", "7-Eleven", null, "Mobile Suica", "7-Eleven", "MaxValu", "7-Eleven", "7-Eleven",
    "FamilyMart", "7-Eleven", "7-Eleven", "7-Eleven", "Ito-Yokado", "Uniqlo", "Ito-Yokado", "McDonald's", "Mobile Suica", "7-Eleven",
  ]);
  // Axis "using … Credit Card no. XX3390 on 24-10-26 21:48:36 IST at SEVEN-ELEVE."
  const axis = got[2];
  assert.equal(axis.amountMinor, 494);
  assert.equal(axis.date, "2026-10-24");
  assert.equal(axis.time, "21:48:36");
  assert.equal(axis.bank, "Axis Bank");
  assert.equal(axis.instrument, "Credit Card");
  assert.equal(axis.last4, "3390");
  assert.equal(axis.merchant?.category, "groceries");
  assert.equal(axis.merchant?.match, "truncated");
  assert.equal(axis.balanceMinor, undefined, "Axis states no balance; none invented");
  // Suica top-ups are money moved into a wallet, not spending.
  assert.equal(got[1].type, "transfer");
  assert.equal(got[1].merchant?.wallet, "Mobile Suica");
  // ICICI "transacted at POS … Bal JPY 65,191.00": a purchase with no shop named — kept, flagged for review.
  assert.equal(got[4].amountMinor, 226);
  assert.equal(got[4].balanceMinor, 65191);
  assert.equal(got[4].needsReview, true);
  // ICICI balance with a stray trailing "0." is read correctly.
  assert.equal(got[6].balanceMinor, 64889);
});

test("misspelled and cut-off merchant names are recognised; lookalikes are not", () => {
  const yes: [string, string][] = [
    ["7-ELEV", "7-Eleven"], ["SEVEN-ELEVE", "7-Eleven"], ["SEVN-ELEVEN", "7-Eleven"], ["MOBILE SUIC", "Mobile Suica"],
    ["7 MOBILE SUIC", "Mobile Suica"], ["MOBILE SUCIA", "Mobile Suica"], ["FAMILYMRT", "FamilyMart"], ["LAWSN", "Lawson"],
    ["DONQUIJOTE", "Don Quijote"], ["MCDONALD S", "McDonald's"], ["STARBUKS", "Starbucks"], ["UNIQLO.CO", "Uniqlo"],
    ["ITOYOKADO", "Ito-Yokado"], ["MAXVALU EKIMAE", "MaxValu"], ["BICCAMRA", "Bic Camera"], ["UBER* EATS PENDING", "Uber Eats"],
  ];
  for (const [raw, name] of yes) assert.equal(identifyMerchant(raw).name, name, raw);
  for (const raw of ["MOTION GYM", "TOKYO", "SMITH M", "SEVEN", "MOBILE", "STEAMY HOT POT", "LIFESTYLE CO", "GRABBER", "ANAND SWEETS"])
    assert.equal(identifyMerchant(raw).known, false, raw);
});

test("dotted merchant names: AMAZON.CO.JP and WWW.AMAZON.CO.JP are Amazon", () => {
  for (const m of [
    "JPY 2480 using Axis Bank Credit Card no. XX3390 on 02-11-26 10:15:00 IST at WWW.AMAZON.CO.JP",
    "JPY 2,480 using Axis Bank Credit Card no. XX3390 on 02-11-26 10:15:00 IST at \nAMAZON.CO.JP.",
    "JPY 1,299.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at AMAZON.CO.JP on 02-Nov-2026 . Current available balance on your Forex Prepaid Card is JPY 77,087.00 0.",
    "JPY 899 Axis Bank Card no. XX3390 02-11-26 10:15:00 IST AMAZON.CO.JP",
  ]) {
    const p = parseSms(m);
    assert.equal(p.merchant?.name, "Amazon", m);
    assert.equal(p.merchant?.category, "shopping");
  }
});

test("ATM withdrawals are cash moved to the Cash wallet, not spending", () => {
  for (const m of [
    "JPY 10,000 withdrawn at ATM using ICICI Bank Forex Prepaid Card XX4821 on 03-Nov-2026. Bal JPY 67,087.00",
    "JPY 10000 using Axis Bank Credit Card no. XX3390 on 03-11-26 11:00:00 IST at SEVEN BANK ATM.",
    "JPY 10,000.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at ATM on 03-Nov-2026 . Current available balance on your Forex Prepaid Card is JPY 67,087.00",
  ]) {
    const p = parseSms(m);
    assert.equal(p.type, "transfer", m);
    assert.equal(p.merchant?.name, "Cash withdrawal");
    assert.equal(p.merchant?.category, "cash");
    assert.equal(p.merchant?.wallet, "Cash");
  }
  // Seven Bank is the ATM network, not 7-Eleven the shop.
  assert.equal(identifyMerchant("SEVEN BANK").name, "Cash withdrawal");
});

test("names read like a person wrote them: Bus, Train, GU, no company or city", () => {
  const is = (raw: string, name: string, category?: string) => { const m = identifyMerchant(raw); assert.equal(m.name, name, raw); if (category) assert.equal(m.category, category, raw); };
  is("for Bus", "Bus", "transport"); is("Bus", "Bus", "transport");
  is("for Transit", "Train", "transport"); is("Kita Station → Minami Station", "Train", "transport");
  is("G U Co Ltd, Springfield, Somewhere", "GU"); is("G U", "GU");
  assert.equal(identifyMerchant("MARKS, SPENCER").name.includes("Spencer") || /SPENCER/i.test(identifyMerchant("MARKS, SPENCER").name), true, "a two-part name keeps both");
});

test("a Japanese card notice in a paste never swallows the other banks' messages", () => {
  const jp = "【楽天カード】カード利用のお知らせ\n利用日: 2026/12/20\n\n利用先: AMAZON.CO.JP\n\n利用金額: 648円";
  const hdfc = "Rs.450.00 debited from A/c XX3302 on 20-12-26 to VPA kirana@okaxis (UPI Ref 912345678901). -HDFC Bank";
  const atm = "Your SMBC account ending 3302: withdrawal of JPY 20,000 at Seven Bank ATM on 2026/12/19.\nAvl Bal: JPY 80,000";
  const otp = "123456 is your OTP for a payment of JPY 5,000. Do not share.";
  const inn = "MUFG: Transfer received JPY 330,000 from Example Studio on 2026/12/18 to account ending 5518.";
  for (const gap of ["\n\n", "\n"]) for (const order of [[jp, hdfc, atm, otp, inn], [hdfc, jp, atm, inn, otp], [hdfc, atm, otp, inn, jp], [jp, jp.replace("648", "900"), hdfc]]) {
    const got = splitMessages(order.join(gap));
    assert.equal(got.length, order.length, JSON.stringify(got));
    const card = got.map((m) => parseSms(m, "2026-12-25")).filter((p) => p.amountMinor === 648);
    if (order.includes(jp)) assert.equal(card.length, 1);
  }
});

// Made-up messages in the shapes Indian banks use.
const read = (s: string) => { const p = parseSms(s, "2026-12-12"); return p.class === "transaction" ? [p.type, p.amountMinor! / 100, p.merchant?.name ?? null] : p.class; };
test("money that hasn't moved, or never will, is not recorded", () => {
  for (const s of [
    "Rs.649.00 will be debited from your A/c XX4321 on 14-12-26 for NETFLIX UPI AutoPay. -HDFC Bank",
    "RAJU KUMAR has requested money Rs 500.00 from you on Google Pay. On approving, Rs 500 will be debited from your A/c.",
    "Rs.5,00,000 loan can be credited to your account XX4321 in 10 mins. Apply: bit.ly/xyz",
    "Rs.1500 credited to your RummyCircle wallet! Claim now http://rc.in/x",
    "Your account XX1234 has been credited with Rs.25,00,000 in KBC lottery. Call 9999999999 to claim",
  ]) assert.ok(!Array.isArray(read(s)), s);
});
test("Indian banks' own shapes: who, how much, and what kind", () => {
  const cases: [string, unknown[]][] = [
    ["Received Rs.60.00 from customer.one@okaxis in your A/c XX1234 on 12-12-26. UPI Ref 600000000001 -Example Bank", ["income", 60, "Customer One"]],
    ["Rs.75.00 debited from A/c XX4321 on 12-12-26 to 9812345678@ybl. UPI Ref 634500000099 -HDFC Bank", ["expense", 75, null]],
    ["Rs.220 Dr. from A/C XXXXXX2233 and Cr. to mohan.dairy@ybl. Ref:634500000008. AvlBal:Rs3100.00(2026:12:12 14:00:00). Not you? Call 18005700 -BOB", ["expense", 220, "Mohan Dairy"]],
    ["आपके खाते XX4321 से रु.500.00 दिनांक 12-12-26 को डेबिट किया गया। उपलब्ध शेष रु.2000.00 -SBI", ["expense", 500, null]],
    ["Aapke A/c XX4321 se Rs 500 kat gaye hain 12-12-26 ko. Bal Rs 2000 -SBI", ["expense", 500, null]],
    ["Payment of Rs 12,000.00 has been received on your ICICI Bank Credit Card XX9012 through Bharat Bill Payment System on 12-DEC-26.", ["transfer", 12000, "Card payment"]],
    ["Paid Rs.40 to Metro Parking from Paytm Wallet. Updated balance: Rs.160. Txn ID 123456789012", ["expense", 40, "Metro Parking"]],
    ["Your a/c no. XXXXXXXX6543 is debited for Rs.1500.00 on 12-12-26 by transfer to LIC OF INDIA. -SBI", ["expense", 1500, "LIC"]],
    ["INR 2,399.00 spent using ICICI Bank Card XX9012 on 12-Dec-26 on IND*Amazon. Avl Limit: INR 1,52,345.67. If not you, call 18002662/SMS BLOCK 9012 to 9215676766.", ["expense", 2399, "Amazon"]],
    // Words that only look like the ones above
    ["Rs.300.00 debited from A/c XX4321 on 12-12-26 to LUCKY STORES. Rs.300 will be credited to the payee shortly. -HDFC Bank", ["expense", 300, "Lucky Stores"]],
    ["Rs.899.00 debited from A/c XX4321 on 12-12-26 to FLIPKART. EMI offers available, T&C apply. -HDFC Bank", ["expense", 899, "Flipkart"]],
    ["Refund of Rs.399.00 from FLIPKART has been credited to your HDFC Bank Credit Card XX7788 on 12-12-26.", ["refund", 399, "Flipkart"]],
    ["Rs.45,000.00 credited to A/c XX4321 on 12-12-26 by ACME SOFTWARE. Avl bal Rs.52,310.00 -HDFC Bank", ["income", 45000, "Acme Software"]],
  ];
  for (const [s, want] of cases) assert.deepEqual(read(s), want, s);
  assert.equal(parseSms("Your EMI of Rs.4,500.00 for Loan XX7001 has been debited from A/c XX4321 on 12-12-26. -HDFC Bank").last4, "4321");
  assert.equal(parseSms("Rs.130.00 debited A/cXX9988 and credited to KUMAR MEDICALS via UPI on 12Dec26. -BOI").bank, "Bank of India");
  assert.equal(parseSms("Rs.130.00 debited A/cXX9988 and credited to KUMAR MEDICALS via UPI on 12Dec26. -State Bank of India").bank, "State Bank of India");
});
test("being paid is money in; paying a bill is money out", () => {
  const read = (s: string) => { const p = parseSms(s, "2026-12-26"); return [p.type ?? null, p.amountMinor == null ? null : p.amountMinor / 100, p.merchant?.name ?? null]; };
  const cases: [string, [string | null, number | null, string | null]][] = [
    ["You have received a payment of Rs 320 on PhonePe for Business", ["income", 320, null]],
    ["Received payment of Rs 700 on PhonePe for Business", ["income", 700, null]],
    ["Payment of Rs 999 received from Asha for order 12", ["income", 999, "Asha"]],
    ["Asha paid you \u20b9700", ["income", 700, "Asha"]],
    ["Google Pay: Asha Rao paid you Rs.700", ["income", 700, "Asha Rao"]],
    ["We have received your payment of Rs 899 for Airtel bill", ["expense", 899, "Airtel"]],
    ["Payment of Rs 899 received by Airtel. Thank you", ["expense", 899, null]],
    ["You have received a payment request of Rs 500 from Asha", [null, null, null]],
  ];
  for (const [s, want] of cases) assert.deepEqual(read(s), want, s);
});
test("a returned cheque moves no money, unless the sum was taken back", () => {
  for (const s of ["Your cheque 000456 for Rs 12,000 issued from A/c XX1234 has been returned: funds insufficient. Charges Rs 590 debited", "Cheque no 000123 for Rs 45,000 deposited in A/c XX1234 returned unpaid due to insufficient funds"]) {
    const p = parseSms(s, "2026-12-26"); assert.equal(p.class, "failed", s); assert.equal(p.reason, "Cheque returned unpaid");
  }
  const p = parseSms("Rs 45,000 debited from A/c XX1234 on 12-12-26, cheque 000123 returned", "2026-12-26");
  assert.deepEqual([p.type, p.amountMinor], ["expense", 4500000]);
});
test("a word that starts like a shop is not that shop", () => {
  for (const s of ["CITY PUBLIC SCHOOL", "PUBLIC SCHOOL"]) assert.ok(!/Publix/.test(identifyMerchant(s).name), s);
  assert.equal(identifyMerchant("PUBLIX SUPER MARKET").name, "Publix");
  for (const s of ["SONY INDIA", "UNION BANK OF INDIA", "ANITA"]) assert.ok(!/IndiGo|Animate/.test(identifyMerchant(s).name), s);
  assert.equal(identifyMerchant("RELIANCE DIGITAL").name, "Reliance Digital");
  assert.equal(identifyMerchant("INDIGO AIRLINES").name, "IndiGo");
});
