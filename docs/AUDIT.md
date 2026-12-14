# Folio audit — December 2026

A full pass over the API, the interface and launch speed, using hostile input and a deliberately awkward account. Then a critical look at what Folio does and doesn't do well.

## How it was tested

- **API:** about 150 hostile requests across every route, from two accounts at once. Huge, negative, malformed and non-numeric amounts. Impossible dates and times. Ids like `1 OR 1=1`. 1 MB passwords, Unicode passwords, emails that are too long. Control characters in names. Brute-forcing login across many emails. One account reaching for another account's data.
- **Interface:** every tab at 390 px (phone), 320 px (small phone) and 1366 px (desktop), on an account with a ¥9.9 billion balance, a $0.01 balance, a 70-character name, Japanese merchant names and 120 transactions in three currencies. The crawl checked for console errors, sideways scrolling, content past the screen edge, clipped text, layout shift, and `NaN`/`undefined` on screen. Then the real flows were driven through the UI: sign-in, adding, editing and deleting a transaction, importing, adding a card, keyboard focus.
- **Speed:** launch timed on a throttled phone (4× slower CPU, 4G-like network). Frame times measured while scrolling, opening sheets and switching tabs.

## What was found and fixed

| Area | Problem | Now |
|---|---|---|
| Budget | Home said **"¥0 over budget"** whenever you were over | Shows the real overspend |
| Budget | "548743% used", and "Monthly budget is over budget" | "999%+"; "You've gone over your monthly budget" |
| Amounts | Above 2^63 the server crashed (500). Between 2^53 and that, amounts were stored wrong (…993 saved as …992) | Refused with "That amount is too large." (limit 10^15 minor units) |
| Amounts | `[1]` was read as 1 | Only numbers and strings are accepted |
| Dates | 30 February, the year 1900 and the year 2099 were stored | Real dates only, from 2000 to a year ahead |
| Times | 25:99 accepted | Real times only |
| Ids | `abc` or `1 OR 1=1` caused 500s on five routes (not exploitable: queries are parameterised) | Clean 404 |
| Balances | A huge balance crashed account creation | Refused |
| Login | Rotating emails bypassed the rate limit (40 tries, never blocked) | Also limited per network: 30 per 15 minutes |
| Passwords | No upper limit (a 1 MB password was hashed); spaces-only accepted; "é" typed differently couldn't sign in | 10–256 characters, not only spaces, Unicode-normalised |
| Text | NUL bytes and bidi overrides (which can reverse how text displays) were stored in names and merchants | Stripped |
| Exchange rates | A slow rate service held Home for 10 s, and again on every request after a failure | Cached rates return at once; at most 3 s with no cache; failures retried after 2 minutes |
| Layout | A white square round the budget ring: Tailwind generated its own `.ring` (and `.block`, `.grid`, `.grow`) over Folio's class names | Those utilities are no longer generated |
| Layout | Large balances pushed the currency pill off the card; small phones scrolled sideways on Plan, Statements and Settings | Amounts shrink to fit; nothing overflows at 320 px |
| Layout | Avatars cut an emoji first letter in half; long names were clipped | Whole first character; names wrap |
| Accessibility | Closing the expense sheet left keyboard focus on the page body | Focus returns to the button that opened it |
| Accessibility | The budget ring reported 548743 out of 100 to screen readers | Valid value, with the real percentage as text |
| Speed | Launch took 2.5 s to become usable on a throttled phone; the splash alone was ~1.3 s of it | 1.5 s. The splash is shorter and taps go through as it zooms away. Onboarding isn't downloaded by signed-in people; tailwind-merge removed. First download 170 → 152 KB (gzipped) |

Regression tests for the API fixes are in `tests/api.test.ts` (44 tests, all passing).

## What held up well

Ownership checks: neither account could read or change the other's cards or transactions. CSRF protection, card numbers (only the last four digits are accepted), push subscription validation (it refuses `javascript:` and internal addresses), the 5 MB body limit, SMS import caps, and the 5-second undo on delete. Scrolling and sheets hold 60 fps even on a 4× slower CPU.

## Update

Since this audit:
- password reset;
- budgets in every currency;
- re-confirmation before deleting an account;
- signed-in devices;
- interface tests;
- an emergency fund goal.

Weaknesses 1 (reset only; emails are still unverified), 3, 6, 7 and 8 below are fixed. See [REPORT.md](REPORT.md).

## Critical appraisal: what's still weak

Most important first.

1. **There is no password reset.** Someone who forgets their password and didn't sign up with Google loses their account and all their data. Emails are never verified either, so a typo at sign-up makes the account unreachable. This is the biggest gap. It needs an email provider (Resend, Postmark) and a reset-by-link flow.
2. **Getting data in still depends on pasting texts.** iPhones don't let apps read SMS. The Shortcuts automation (`/api/ingest/sms`) is the real fix, but it's buried in Settings and takes several steps. Every expense that isn't captured makes the budget wrong, and research on finance apps finds automatic capture is what keeps people using them (Pagel, Columbia: the benefit comes from making financial information cheaper to see). Making the Shortcut setup a guided step in onboarding would do more than any visual change.
3. **Budgets ignore other-currency spending unless you set a rate by hand.** Home and Overview convert with live ECB rates, but the monthly budget and the budget alerts only count spending in your base currency. Rupee spending is listed under "Not included above". For a student spending in two currencies, the budget is understated by default. Fix: use the live rate as a labelled estimate when no rate has been set.
4. **The server is far from you.** It runs in Sydney, beside the database, while you're in Japan: about 110 ms each way on every request. Moving both to Tokyo would make every screen faster, but it's a database migration.
5. **Real issuers' card art.** Onboarding and the card designs show American Express, Chase Sapphire and Indian bank cards. That's fine for a personal app, but a trademark problem if Folio is ever published or listed on the App Store.
6. **No interface tests in the repo.** The "¥0 over budget" bug sat on the most visible card in the app because only the API is tested. The crawl and flow scripts from this audit should become a small Playwright suite in CI.
7. **Deleting an account is one request with no re-confirmation on the server.** The interface asks first, and CSRF protection blocks other sites, but a stolen session could wipe everything. Require the password again (or a fresh Google sign-in) for deletion.
8. **No list of signed-in devices.** Sessions last 30 days, and the only way to end them is to change your password.
9. **Tab switches on slower phones.** Each new screen takes about two frames to build before its entrance plays (one long frame of ~130 ms on a 4× slower CPU). It isn't visible on a recent iPhone. If it becomes noticeable, build the incoming screen with React's `startTransition` so the old one keeps animating.

## What research suggests adding

- **Remittance and allowance tracking.** Study-abroad guides keep returning to the same pain: money from home shrinks or grows with the exchange rate, and transfer fees vary. Folio already knows both currencies. It could show what this month's allowance was worth in yen against last month, and log the fee each transfer cost. ([Times Higher Education](https://www.timeshighereducation.com/student/advice/how-budget-international-student), [Remitly](https://blog.remitly.com/finance/budgeting-tips-international-students), [IDP](https://www.idp.com/blog/budgeting-as-international-student-manage-your-money-abroad/))
- **An emergency fund goal.** These guides also recommend a buffer for an unexpected flight home. A single savings goal with a progress ring would fit Plan.
- **Subscription detection and bill reminders.** Across 2026 app roundups, this is the feature most often credited with saving people money. Folio already marks recurring transactions; listing them in one place with their next date would make that visible. ([NerdWallet](https://www.nerdwallet.com/finance/learn/best-expense-tracker-apps), [Penny Hoarder](https://www.thepennyhoarder.com/budgeting/best-expense-tracking-app/))
- **Budgeting, not just tracking.** A Lancaster study of 45 top budgeting apps found most of them track spending well but give little support for planning ahead. Folio's month-end projection is a start. Letting you plan next month's budget from this month's categories would go further. ([Lancaster University](https://eprints.lancs.ac.uk/200745/1/Evaluating_Budgeting_Apps_Limited_Support_for_Budgeting_Compared_to_Tracking_.pdf))
- **Trust.** A pilot with young adults found finance apps raise awareness but leave people unsure whether to trust the numbers. Folio's "verified" and "estimate" labels are exactly the right instinct; keep them on every converted figure. ([Filene / UC Irvine](https://escholarship.org/uc/item/51m3h0kd), [Columbia Business School](https://business.columbia.edu/insights/chazen-global-insights/how-finance-apps-can-boost-savings))
