<div align="center">

<img src="public/icons/folio.svg" width="96" height="96" alt="Folio" />

# Folio

**Your money, read straight from your bank messages.**

A personal finance app for students abroad: cards, cash, a scholarship and a few shares, all in one calm place.

[**Open Folio →**](https://folio-ivory-six.vercel.app)

<br />

<img src="docs/images/hero.png" alt="Folio on iPhone: the folder, a card and the monthly budget" />

</div>

<br />

## Why I built it

I'm a student in Japan. I pay with an Indian forex card and a Japanese credit card, top up a Suica, live on a monthly scholarship and own a few Indian stocks. No app handled all of that, and none could read my bank's text messages, so I tracked it by hand.

Now I paste the messages in and Folio does the rest: what I bought, where, with which card, how much of the month's budget is left, which scholarship payments actually arrived, and what my shares are worth. Every number comes from my own records. When something is an estimate, Folio says so.

## What it does

|  |  |
|---|---|
| **Reads bank messages** | Amount, shop, card and date, even when the bank cuts a name short (`SEVEN-ELEVE`, `MOBILE SUIC`). Adding an expense starts with the message; typing it in by hand is one tap away. |
| **Sorts spending** | About 200 Japanese and Indian shops recognised. Fix a category once and Folio remembers it. |
| **Keeps a budget** | What's left this month, the daily pace, and where it's heading by month-end. Spending in every currency counts, converted at your own rate or the live ECB rate, and marked as an estimate. |
| **Plans** | An amount for a stretch of days, like a trip or the rest of the month: counts every wallet and category unless you pick some, can leave categories out, can repeat weekly or monthly, and shows what's left per day. |
| **Automation** | On iPhone, a Shortcuts automation logs bank texts as they arrive (a message containing your bank's name) and Apple Pay taps (the Wallet transaction trigger), both with a private key that Folio shows once. |
| **Emergency fund** | A goal for the unexpected, like a sudden flight home: what you've saved (an account you choose, or an amount you type), and how many months it would last. |
| **Tracks income** | Scholarships and allowances count only once you mark them received. Money from home in another currency shows what it's worth where you live today, and how that changed in a month. |
| **Every card in one folder** | Real card art, balances worked back from your latest message, month by month. |
| **Statements** | A till receipt on screen; a proper bank-style statement as a PDF, per card or for all accounts together. |
| **Live prices** | Indian shares through your own Groww key, live exchange rates from the ECB. |
| **Notifications** | Spending, budget alerts, card bills and scholarship days, and a nudge when nothing's been added for a few days. Quiet at night. Settings has a test button to check they reach your phone. |

<br />

<div align="center">
<img src="docs/images/gallery.png" alt="Six Folio screens: folder, card, budget, activity, statements and cards" />
</div>

<br />

## On the web

The same app on a big screen: an overview dashboard with Money Flow, spending, balances and your cards.

<img src="docs/images/desktop-light.png" alt="Folio on desktop, light" />
<img src="docs/images/desktop-dark.png" alt="Folio on desktop, dark" />

## Design

- **Sky and glass.** A halftone sky drawn in code drifts behind frosted panels; at night it turns to dark clouds and a moon, with pure black surfaces.
- **Liquid glass.** One glass lens slides between tabs and stretches as it moves; you can drag it across them. Panels catch the light under the pointer.
- **Motion that keeps up.** Sheets run on the compositor, springs carry your velocity, and everything respects Reduce Motion.

App Store–size screenshots (1290 × 2796) are in [`docs/store`](docs/store).

<sub>All screenshots use a demo account with sample data.</sub>

## Built with

React, TypeScript and Vite on the front end; an Express API on Vercel with Supabase Postgres. Share prices from the Groww Trade API, exchange rates from the ECB via Frankfurter, charts from TradingView.

## Run it locally

```bash
npm install
npm run build
npm start
```

Then open http://localhost:8787. No database setup is needed: without `DATABASE_URL` it uses a built-in local database.

For hot reload while you work, run `npm run dev`. Run `npm test` for the tests.

## Deploy

1. Create a Supabase project. Copy the **Transaction pooler** connection string.
2. Import this repo into Vercel and add these environment variables:

| Variable | Needed | What it's for |
|---|---|---|
| `DATABASE_URL` | Yes | The Supabase connection string |
| `FOLIO_SECRET` | Yes | A long random string (`openssl rand -hex 32`) |
| `CRON_SECRET` | No | Protects the scheduled notification jobs |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | "Continue with Google". Redirect URI: `https://<your address>/api/auth/google/callback`. Without them the button is hidden. |
| `GROWW_OWNER_EMAIL`, `GROWW_API_KEY`, `GROWW_API_SECRET` | No | Live share prices for the owner's account (others add their own key in the app) |
| `DATABASE_CA` | No | The Supabase certificate, to verify the database's TLS |
| `RESEND_API_KEY`, `MAIL_FROM` | For password reset | Sends reset links through [Resend](https://resend.com). `MAIL_FROM` is an address on a domain you've verified there, e.g. `Folio <hello@yourdomain.com>`. Without them "Forgot your password?" is hidden. |
| `APP_URL` | No | The address used in emailed links. Defaults to the Vercel production address. |

Folio creates its own tables on first run. Add your Groww key from the app's Profile screen, or put the owner's key in `.env` (see `.env.example`).

## Privacy and security

Your data is only visible to your account. Folio stores just the last four digits of a card, never the full number, and API keys are encrypted at rest.

- Passwords are 10 to 256 characters and hashed with scrypt. They're Unicode-normalised, so the same password typed on another keyboard still works.
- Forgot your password? A one-time link by email, valid for 30 minutes. Asking for one gives the same answer whether or not the email has an account, and using it signs every other device out.
- Settings › Signed-in devices lists where you're signed in; sign out any of them.
- Deleting your account needs your password again (or, for a Google account, a sign-in within the last ten minutes).
- Sign-in attempts are rate-limited per address and per network; sign-ups per network.
- Every state-changing request needs a custom header that cross-site forms can't send.
- Amounts are integers in each currency's smallest unit, up to 10^15. Dates must be real (no 30 February), from 2000 to a year ahead.
- Exchange rates are live ECB reference rates, cached. If the rate service is slow, Folio shows the last rates it has (marked as converted) rather than making you wait.

## Tests

`npm test` runs the API tests: sign-up and sign-in, password reset, signed-in devices, bank-message parsing, budgets in several currencies, income, the emergency fund, plans, Apple Wallet taps, Google sign-in, and hostile input (huge or malformed amounts, impossible dates, junk ids, Unicode passwords).

`npm run test:ui` builds the app and runs it in a real browser against an awkward account: every tab at phone and small-phone sizes (no errors, no sideways scrolling, no `NaN`), the budget card, adding an expense, and sign-in with password reset. It needs Chromium for Playwright (`npx playwright install chromium` once). [`docs/AUDIT.md`](docs/AUDIT.md) has the latest full audit: what was tested, what was fixed, and what's still weak. [`docs/REPORT.md`](docs/REPORT.md) is a critical report on Folio compared with other money apps.

### Ready-made iPhone shortcuts

`scripts/make_shortcuts.py` builds Folio's two Shortcuts already filled in ("Folio Bank SMS" and "Folio Apple Wallet"), each asking only for the user's Folio link while it's added. iPhones open only signed shortcuts, so sign them once on a Mac signed in to iCloud:

```bash
bash scripts/sign-shortcuts.sh
```

Commit and push the two signed files in `public/shortcuts/`. Automation then shows an **Add shortcut** button that copies the user's link and opens the shortcut.

## Market data from NSE

Indices, movers, share prices and charts come from NSE's two public MCP servers (`server/services/nse.ts`), called by Folio's server for signed-in people only. Live answers are kept for a minute, end-of-day ones for six hours; when NSE can't be reached the last good answer is shown with its time. BSE isn't covered. Check NSE's terms before showing its data without a login.

## Heat map

Taps are counted anonymously: screen, control and a spot on a grid, never amounts, shops, text or who. Anyone can switch it off under Profile > Privacy. The owner (`FOLIO_OWNER_EMAIL`) sees it over the live app from Profile > Heat map. `npm run build && npm run heatmap` runs everyday tasks and checks the size of every control before release.
