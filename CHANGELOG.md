# Changelog

## v1.1.0 - 2026-05-04

- Added Product image self-healing with `npm run repair:product-images`.
- Replaced fragile external Product image links with Stripe-hosted File Links.
- Added in-memory image validation, resize, and JPEG compression through `sharp`.
- Added hourly Product image repair before transaction generation in Docker.
- Repaired existing Products so they use valid, unique, Stripe-hosted images.
- Updated README and CLAUDE guidance for the Docker schedule, image pipeline, and release workflow.

## v1.0.0 - 2026-05-04

- Added Docker hourly mode for Stripe test activity.
- Added balanced hourly transactions, balance maintenance top-ups, daily catalogue generation, and Telegram summaries.
- Added staged generators for Billing, Checkout, Payment Methods, Connect, Fraud/Risk, Tax, Identity/Files, Issuing, and Financial Connections.
