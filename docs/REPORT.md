# Folio: a critical report

December 2026. Written after a full audit of the code, the API under hostile input, every screen with an awkward account, and launch speed on a throttled phone (see [AUDIT.md](AUDIT.md)). Then compared with the apps a student in Japan with Indian money would realistically use instead.

## The verdict in one paragraph

Folio solves a real problem that no mainstream app solves: one person, two countries, two currencies, cards from both, a scholarship and a few Indian shares. Its craft is well above a personal project. The design is distinctive, it's honest about estimates, and the server is now hardened. Its weakness is getting money in and keeping it right. Everything depends on the person pasting bank texts. There is no way back into an account if the password is lost. And the budget, the feature people open the app for, leaves out half the money of a two-currency student unless they set a rate by hand. Fix those three and Folio is better at its niche than anything on the market. Leave them and it's a beautiful tracker people stop feeding.

## What's good

**It fits a gap the market leaves open.**
- Japanese apps (Money Forward ME, Zaim) sync Japanese banks but know nothing about Indian cards or rupees.
- Indian apps (axio, formerly Walnut; Fold) read Indian bank texts or use the Account Aggregator framework, but don't work for a life in yen.
- The big global apps (YNAB, Monarch, Copilot) are US-centred. YNAB can't mix currencies in one budget, Monarch leans on a single base currency, and Copilot is US-only.

Folio is built around exactly this person.

**Reading bank texts is genuinely good.**
- About 196 merchants are recognised, including names banks cut short (`SEVEN-ELEVE`, `MOBILE SUIC`).
- Multi-line messages are kept together.
- Duplicates are caught, and a category you correct is remembered.
- 2,000 messages can be pasted at once, and a 2 MB paste is parsed in 18 ms.

**It's honest about numbers.**
- Converted and estimated figures are labelled "estimate"; figures straight from your records are labelled "verified".
- Income only counts once you mark it received.
- Research on finance apps finds this kind of trust is what young users lack most.

**It's well made.**
- The design is distinctive: the halftone sky, the card folder, liquid glass and the till-receipt statements.
- Sheets track your finger and carry your flick's speed, and Reduce Motion and keyboard focus are respected.
- Scrolling and sheets hold 60 fps even on a 4× slower phone.
- Deleting a transaction can be undone for five seconds instead of nagging with a confirmation.

**It's careful with data.**
- Only card last-fours are stored, and keys are encrypted.
- Requests need a CSRF header, and logins are rate-limited per address and per network.
- Neither test account could reach the other's data.
- JSON export and CSV statements mean you can always leave with your data.

**It covers the whole picture:** spending, budget and month-end projection, recurring payments, scholarship income, card cycles and due dates, Groww shares, live exchange rates, push notifications and PDF statements.

## What's bad

Ranked by how much each one hurts someone actually using Folio.

1. **No password reset.** A forgotten password, or a mistyped email at sign-up (emails aren't verified), means the account and its history are gone for good. Every competitor has this. It's the most serious gap because the failure is permanent.
2. **Everything depends on pasting texts.** Money Forward, Zaim, Fold and Monarch pull transactions in automatically. Folio waits for you, and every text you forget makes the budget wrong without saying so. This is the one-person-niche trade-off (no bank sync exists for both countries at once), but the app does little to make pasting fast or habitual. There's no "you haven't added anything in 4 days" nudge, and no paste-all-at-once prompt when you open it.
3. **The budget ignores rupee spending by default.** Home converts with live rates, but the monthly budget, the budget ring and the alerts count only spending in your base currency. Other currencies appear under "Not included above" unless you set a rate by hand. For the person Folio is built for, the budget shows less spending than there really was, so it says "on pace" when it isn't.
4. **No savings goal.** Every study-abroad money guide says the same thing: keep a buffer for an emergency flight home. Monarch, Zaim and YNAB all have goals. Folio has a budget and nothing to save towards.
5. **Smaller gaps.**
   - **Testing:** only the API has automated tests. The "¥0 over budget" bug sat on Home's main card because nothing checks the screens.
   - **Account deletion:** it needs no re-confirmation on the server, so a stolen session could wipe everything.
   - **Sessions:** there's no list of signed-in devices, and the only way to sign others out is to change your password.
   - **Assistant:** the AI assistant exists on the server, but nothing in the app opens it, and it needs your own Anthropic key.
6. **Distance.** The server and database are in Sydney while you're in Japan, about 110 ms on every request. *(Not being changed for now.)*
7. **Real issuers' card art** in onboarding and card designs, a trademark risk if Folio is ever published. *(Not a concern for now.)*

## Compared with the market

| | Folio | Money Forward ME / Zaim | axio / Fold (India) | YNAB / Monarch / Copilot |
|---|---|---|---|---|
| Japan + India in one place | **Yes** | Japan only | India only | Neither (US-centred) |
| Several currencies in one budget | Partly: shown converted, but the budget counts only the base currency | No | No | No (YNAB), single base (Monarch), US only (Copilot) |
| How spending gets in | Paste bank texts (parsed well) | Automatic bank and card sync, receipt scanning | SMS reading (axio) or Account Aggregator (Fold) | Automatic bank sync |
| Scholarship / allowance income | **Yes**, counted when received | Generic income | Generic income | Generic income |
| Indian shares | **Yes** (Groww) | No | Some (Fold) | US brokerages |
| Savings goals | **No** | Yes | Some | Yes |
| Password reset | **No** | Yes | Yes | Yes |
| Subscriptions / recurring | Yes, detected | Yes | Yes | Yes |
| Shared household | No | Yes | No | Monarch: yes |
| Price | Free | Free, paid tiers | Free; Fold Plus ₹349/month | ~$100–110/year |
| Design and motion | **Best in this group** | Functional | Functional | Copilot is polished; others plain |

**Where Folio could be better than the market, not just level with it:**
- **Two-currency budgeting done properly.** Count every currency at the live rate, labelled as an estimate. None of the big apps do this well; it's Folio's natural advantage.
- **Allowance and remittance awareness.** What this month's money from home was worth in yen compared with last month, and what each transfer cost in fees. No app in the table does this.
- **An emergency-flight goal**, sized to a real fare home, rather than a generic savings pot.
- **Making pasting a habit:** a gentle reminder when nothing has been added for a few days, and the paste box offered first when the app opens with something on the clipboard.

## Since this report

Done:
- **Password reset:** a one-time link by email, valid 30 minutes. Needs `RESEND_API_KEY` and `MAIL_FROM` in production.
- **Budgets count every currency:** at your own rate or the live ECB rate, labelled as estimates.
- **Emergency fund goal** on Plan.
- **The smaller gaps:**
  - interface tests in the repo (`npm run test:ui`);
  - re-confirmation before deleting an account;
  - a list of signed-in devices, with sign-out.

- **Money from home:** income in another currency shows its worth in your base currency today and a month ago.
- **Pasting as a habit:** after four quiet days, a card on Home and one notification ask for any bank texts.

Still open: email verification at sign-up, and the AI assistant (built on the server, not reachable in the app).

Not changing:
- getting data in (it stays pasting texts; no Shortcuts work);
- the database location;
- the onboarding card art.

## Sources

- Japanese apps: [Money Forward ME (App Store)](https://apps.apple.com/jp/app/id594145971), [Zaim (App Store)](https://apps.apple.com/jp/app/zaim/id445850671?l=en)
- Indian apps: [Fold (Zerodha Rainmatter)](https://zerodha.com/z-connect/rainmatter/introducing-fold), [SMS expense apps in India](https://getfinny.app/blog/sms-expense-tracking-app), [axio review](https://echai.ventures/wealth/r/axio-income-and-expense-tracker--t5-su-money-1-r054)
- Global apps: [YNAB vs Monarch vs Copilot](https://www.asianefficiency.com/technology/copilot-money-vs-monarch-vs-ynab/), [Copilot vs YNAB](https://www.copilot.money/compare/ynab), [Monarch vs YNAB](https://envelopebudgeting.com/articles/monarch-vs-ynab)
- Research: [Filene / UC Irvine pilot](https://escholarship.org/uc/item/51m3h0kd), [Columbia Business School](https://business.columbia.edu/insights/chazen-global-insights/how-finance-apps-can-boost-savings), [Lancaster University](https://eprints.lancs.ac.uk/200745/1/Evaluating_Budgeting_Apps_Limited_Support_for_Budgeting_Compared_to_Tracking_.pdf)
- Students abroad: [Times Higher Education](https://www.timeshighereducation.com/student/advice/how-budget-international-student), [IDP](https://www.idp.com/blog/budgeting-as-international-student-manage-your-money-abroad/)

Third-party comparison sites disagree on some prices and features; check the vendors' own pages before relying on a specific figure.
