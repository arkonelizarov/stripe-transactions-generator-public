# Stripe Transactions Generator

Docker-ready Stripe test-mode data generator for keeping a sandbox account alive with realistic payments, payouts, refunds, Connect activity, Billing artefacts, Product Catalogue data, and daily Telegram reports.

The project is intentionally test-mode only. Every script refuses to run unless `STRIPE_SECRET_KEY` starts with `sk_test_`.

Current release: `v1.1.0`.

## What It Does

- Creates 10-15 mixed financial events per hour while the Docker worker is running.
- Keeps all generated financial amounts in the practical test range of `$5-$50`.
- Adds a small balance maintenance top-up before every hourly run.
- Creates 2-3 Product Catalogue bundles per day instead of flooding the catalogue every hour.
- Repairs Product Catalogue images before every hourly run.
- Sends Telegram alerts for balance, top-up, and payout problems.
- Sends a daily Telegram summary of everything added in the last 24 hours.
- Uses varied human names, countries, product names, descriptions, amounts, payment methods, and metadata.

## Generated Data

Hourly financial activity can include:

- Payments
- Refunds
- Top-ups
- Payouts
- Customer cash balance funding
- Dispute source payments
- Connect destination charges
- Application fees
- Transfers

Daily catalogue activity can include:

- Products with validated, unique, Stripe-hosted images
- Prices
- Marketing features
- Entitlement Features
- Product-feature attachments
- Coupons with unique terms
- Promotion Codes
- Tax Rates
- Shipping Rates

Staged/manual generators also cover Billing, Checkout, Payment Methods, Connect, Fraud/Risk, Tax, Identity/Files, Issuing, and Financial Connections where the Stripe account has the required product access.

## Quick Start

```bash
git clone git@github.com:arkonelizarov/stripe-transactions-generator.git
cd stripe-transactions-generator
cp .env.example .env
```

Edit `.env` and set:

```bash
STRIPE_SECRET_KEY=sk_test_your_key_here
TELEGRAM_API_KEY=your_telegram_bot_token_here
```

Start the worker:

```bash
docker compose up -d --build
```

Watch logs:

```bash
docker compose logs -f stripe-transactions-generator
```

Stop it:

```bash
docker compose down
```

## Docker Schedule

The Docker worker loops forever while Docker is running:

- Every hour: creates a balance maintenance top-up and 10-15 mixed transaction-budget units.
- Before every hourly run: checks all Product images and replaces missing, broken, external, or duplicated images.
- Every 24 hours: creates 2-3 catalogue bundles and sends a Telegram daily summary.
- If the computer is off, nothing runs. When Docker starts again, the loop resumes.

Configured defaults:

```env
SEED_INTERVAL_SECONDS=3600
HOURLY_TRANSACTIONS_MIN=10
HOURLY_TRANSACTIONS_MAX=15
BALANCE_TOPUP_MIN=500
BALANCE_TOPUP_MAX=5000
CATALOG_INTERVAL_HOURS=24
CATALOG_DAILY_MIN=2
CATALOG_DAILY_MAX=3
CATALOG_FEATURES_PER_PRODUCT=3
```

Amounts are in minor currency units. For USD, `500` means `$5.00` and `5000` means `$50.00`.

## Environment

`.env` is ignored by Git. Do not commit real API keys or Telegram tokens.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `STRIPE_SECRET_KEY` | Yes | - | Stripe test secret key. Must start with `sk_test_`. |
| `ALL_TYPES_CURRENCY` | No | `usd` | Currency for hourly financial events. |
| `STAGED_CURRENCY` | No | `usd` | Currency for staged/catalogue generators. |
| `HOURLY_TRANSACTIONS_MIN` | No | `10` | Minimum hourly transaction-budget units. |
| `HOURLY_TRANSACTIONS_MAX` | No | `15` | Maximum hourly transaction-budget units. |
| `BALANCE_TOPUP_MIN` | No | `500` | Minimum hourly balance top-up amount. |
| `BALANCE_TOPUP_MAX` | No | `5000` | Maximum hourly balance top-up amount. |
| `CATALOG_INTERVAL_HOURS` | No | `24` | How often catalogue bundles are generated. |
| `CATALOG_DAILY_MIN` | No | `2` | Minimum catalogue bundles per daily run. |
| `CATALOG_DAILY_MAX` | No | `3` | Maximum catalogue bundles per daily run. |
| `CATALOG_FEATURES_PER_PRODUCT` | No | `3` | Entitlement Features attached to each generated Product. |
| `STRIPE_TOPUP_SOURCE` | No | `btok_us_verified` for USD | Test source used for top-ups. |
| `STRIPE_PAYOUT_DESTINATION` | No | `btok_us` | Test payout destination. |
| `STRIPE_CONNECTED_ACCOUNT` | No | empty | Optional existing Connect account ID. Empty means the generator may create test connected accounts where needed. |
| `TELEGRAM_API_KEY` | No | empty | Telegram bot token for alerts and summaries. |
| `TELEGRAM_CHAT_ID` | No | auto-detected | Optional fixed Telegram chat ID. If empty, send any message to the bot once so `getUpdates` can discover the chat. |
| `DAILY_SUMMARY_HOURS` | No | `24` | Lookback window for daily summary. |

## Telegram Setup

1. Create or use a Telegram bot through BotFather.
2. Put the bot token into `.env` as `TELEGRAM_API_KEY`.
3. Send any message to the bot from the chat where you want notifications.
4. Run a test:

```bash
npm run notify:daily-summary
```

If auto-detection is not desired, set `TELEGRAM_CHAT_ID` explicitly.

Telegram alerts are sent when balance-sensitive flows fail, especially top-ups and payouts. The daily summary includes counts for payments, refunds, top-ups, payouts, transfers, collected fees, customers, products, prices, coupons, tax rates, shipping rates, entitlement features, and product-feature attachments.

## Manual Commands

Install dependencies:

```bash
npm install
```

Run one hourly-style transaction pass:

```bash
npm run seed:all-types:hourly
```

Run exactly 10 transaction-budget units:

```bash
node src/seed-all-types-30.mjs --total 10
```

Run one catalogue seed:

```bash
npm run seed:catalog
```

Run selected staged groups:

```bash
npm run seed:stage -- --stage billing,checkout,connect --count 1
```

Send the daily Telegram summary manually:

```bash
npm run notify:daily-summary
```

## Available Scripts

| Command | Purpose |
| --- | --- |
| `npm run seed` | Configurable PaymentIntents. |
| `npm run seed:mixed` | Payments and refunds. |
| `npm run seed:payouts` | Test payouts with balance funding. |
| `npm run seed:categories` | Category batches with payments, fees, transfers, top-ups, and payouts. |
| `npm run seed:varied` | Varied payments, statuses, fees, transfers, top-ups, and payouts. |
| `npm run seed:platform-payouts` | Main-account platform payouts. |
| `npm run seed:all-types` | Legacy all-types batch mode. |
| `npm run seed:all-types:hourly` | Balanced hourly financial activity. |
| `npm run seed:catalog` | Product Catalogue bundle generation. |
| `npm run repair:product-images` | Self-heals Product images and converts them to Stripe-hosted File Links. |
| `npm run seed:stage` | Stage runner for selected artifact groups. |
| `npm run seed:stage:verified` | Runs the core verified stages. |
| `npm run notify:daily-summary` | Sends a Telegram summary for the last 24 hours. |

## Staged Groups

| Stage | Creates |
| --- | --- |
| `core` | Payments, failed payments, manual capture, refunds, top-ups, payouts, dispute source payments. |
| `billing` | Products, Prices, Features, Tax Rates, Coupons, Promotion Codes, Test Clocks, Customers, Subscriptions, Invoice Items, Invoices, Credit Notes, cash balance funding, Shipping Rates. |
| `checkout` | Checkout Sessions, Payment Links, subscription Checkout Sessions, Billing Portal Sessions. |
| `payment-methods` | Payment Methods, Setup Intents, SEPA, card variants, 3DS and insufficient-funds scenarios. |
| `connect` | Connected Accounts, Account Links, External Accounts, Application Fees, Fee Refunds, Transfers, Transfer Reversals. |
| `fraud-risk` | Review/dispute-oriented test activity, Value Lists, Value List Items where available. |
| `tax` | Tax Calculations and Tax Transactions where account settings allow it. |
| `identity-files` | Files, File Links, Verification Sessions and reports where available. |
| `issuing` | Issuing objects where the account has Issuing enabled. |
| `financial-connections` | Financial Connections Sessions and linked test-account flows where available. |

## Product Images

Generated Products do not depend on fragile external hotlinks. For every Product image, the generator:

- Downloads the source image in memory only.
- Verifies HTTP status, image content type, byte size, and JPEG/PNG/WebP signature.
- Rejects duplicate source images.
- Resizes and compresses the image to a small JPEG in memory.
- Uploads it to Stripe Files with `business_logo` purpose.
- Stores the public Stripe File Link URL on the Product.

No image files are saved locally. The hourly Docker loop also runs `npm run repair:product-images`, which replaces missing, broken, external, or duplicated Product images.

## Pricing Tables

Stripe Pricing Tables are not exposed by the installed Stripe API/SDK. The direct `/v1/pricing_tables` endpoint returns `404 Unrecognized request URL`.

The generator prepares everything a Pricing Table needs: Products, Prices, marketing features, and catalogue metadata. The actual Pricing Table object must be created once in the Stripe Dashboard.

## Notes

- Use test-mode Stripe keys only.
- Generated test data affects test dashboards, balances, exports, and reports.
- Stripe top-ups have account limits, including weekly limits. This project keeps amounts small by default.
- Stripe does not allow API clients to backdate the real `created` timestamp. Scripts use metadata such as `run_id`, `category`, `sequence`, and `simulated_date` for filtering.
- `.env` and logs are ignored by Git.

## Release Notes

See [CHANGELOG.md](./CHANGELOG.md) for version history.

## Troubleshooting

Check container status:

```bash
docker compose ps
```

Follow logs:

```bash
docker compose logs -f stripe-transactions-generator
```

Rebuild after code changes:

```bash
docker compose up -d --build --force-recreate
```

Check Stripe balance:

```bash
node -e 'import "dotenv/config"; import Stripe from "stripe"; const stripe = new Stripe(process.env.STRIPE_SECRET_KEY); console.log(await stripe.balance.retrieve());'
```

If Telegram messages are not sent, send any message to the bot once or set `TELEGRAM_CHAT_ID`.

## License

Private project. Add a license before publishing publicly.
