#!/bin/sh
set -u

interval="${SEED_INTERVAL_SECONDS:-3600}"
min_transactions="${HOURLY_TRANSACTIONS_MIN:-10}"
max_transactions="${HOURLY_TRANSACTIONS_MAX:-15}"
balance_topup_min="${BALANCE_TOPUP_MIN:-500}"
balance_topup_max="${BALANCE_TOPUP_MAX:-5000}"
catalog_interval_hours="${CATALOG_INTERVAL_HOURS:-24}"
catalog_daily_min="${CATALOG_DAILY_MIN:-2}"
catalog_daily_max="${CATALOG_DAILY_MAX:-3}"
catalog_features_per_product="${CATALOG_FEATURES_PER_PRODUCT:-3}"
cycle=0

echo "Starting Stripe hourly seeder. Interval: ${interval}s"
echo "Hourly transaction budget: ${min_transactions}-${max_transactions}"
echo "Hourly balance top-up: ${balance_topup_min}-${balance_topup_max} minor currency units"
echo "Catalog seed: ${catalog_daily_min}-${catalog_daily_max} bundle(s) every ${catalog_interval_hours} hour(s)"

while true; do
  cycle=$((cycle + 1))
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Checking Product Catalogue images"

  if node src/repair-product-images.mjs; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Product image check finished successfully"
  else
    status="$?"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Product image check failed with exit code ${status}"
  fi

  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Running balanced hourly transaction seed"

  if node src/seed-all-types-30.mjs --min "${min_transactions}" --max "${max_transactions}" --balance-topup-min "${balance_topup_min}" --balance-topup-max "${balance_topup_max}"; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Hourly transaction seed finished successfully"
  else
    status="$?"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Hourly transaction seed failed with exit code ${status}"
  fi

  if [ "${catalog_interval_hours}" -gt 0 ] && [ $((cycle % catalog_interval_hours)) -eq 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Running catalog seed"

    if node src/seed-catalog.mjs --min "${catalog_daily_min}" --max "${catalog_daily_max}" --features "${catalog_features_per_product}"; then
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Catalog seed finished successfully"
    else
      status="$?"
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Catalog seed failed with exit code ${status}"
    fi

    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Sending daily Telegram summary"
    if node src/send-daily-summary.mjs --hours 24; then
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daily Telegram summary finished successfully"
    else
      status="$?"
      echo "[$(date '+%Y-%m-%d %H:%M:%S')] Daily Telegram summary failed with exit code ${status}"
    fi
  fi

  echo "Sleeping for ${interval}s"
  sleep "$interval"
done
