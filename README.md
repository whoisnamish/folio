<div align="center">

<img src="public/icons/folio.svg" width="88" height="88" alt="Folio" />

# Folio

A personal finance app that reads your bank messages and keeps track of your money for you.

[Open Folio](https://folio-ivory-six.vercel.app)

<br />

<img src="docs/images/hero.png" alt="Folio on iPhone: Plan, Home and Activity" />

</div>

## About

I built Folio for myself. I'm a student in Japan. I pay with an Indian forex card and a credit card, live on a monthly scholarship, and own a few Indian stocks. No app handled all of that, and none could read my bank's text messages, so I was tracking everything by hand.

Now I paste in the messages and Folio does the rest. It works out what I bought, where, and with which card. It shows how much of my budget is left, which scholarship payments have actually arrived, and what my stocks are worth.

Every number comes from my own records. If something is an estimate, the app says so.

## What it does

- **Reads bank messages.** It picks out the amount, shop, card and date, even when the bank cuts a name short (`SEVEN-ELEVE`, `MOBILE SUIC`).
- **Sorts spending.** About 200 Japanese and Indian shops are recognised. Fix a category once and Folio remembers it.
- **Tracks a budget.** You see what's left for the month and how fast you're spending.
- **Keeps scholarships separate.** A payment counts only once you mark it as received.
- **Values your stocks** at real market prices.
- **Sends notifications** for spending, budget alerts, card bills and scholarship payments. It stays quiet at night.
- **Answers questions** like "How much did I spend this month?" using your own records.

<img src="docs/images/screens.png" alt="Transaction, import, income and Ask screens" />

## Setup

New users answer a few short questions: what they want help with, their currency, their budget and a colour. The app is set up around those answers.

<img src="docs/images/onboarding.png" alt="The setup steps" />

## Light and dark

<img src="docs/images/modes.png" alt="Light mode, dark mode and notification settings" />

## Desktop

<img src="docs/images/desktop.png" alt="Folio on a desktop browser" />

<sub>Screenshots use a demo account with sample data.</sub>

## Built with

React, TypeScript and Vite on the front end. An Express API runs on Vercel, with Supabase Postgres for data. Share prices come from the Groww Trade API, exchange rates from the ECB (via Frankfurter), and market-watch charts from TradingView. The design follows Apple's Human Interface Guidelines.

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

Folio creates its own tables on first run. Add your Groww and Anthropic API keys from the app's Profile screen, or put the owner's Groww key in `.env` (see `.env.example`).

## Privacy

Your data is only visible to your account. Folio stores just the last four digits of a card, never the full number.
