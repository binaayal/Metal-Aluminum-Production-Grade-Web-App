#!/usr/bin/env bash
# Prove a backup restores: load it into a brand-new scratch database on the same
# server, check the schema is fully migrated, compare row counts with the source, and
# re-hash every receipt photo. The scratch database is always dropped afterwards.
#
#   DATABASE_URL=postgresql://... [DUMP=path/to.dump | BACKUP_DIR=dir] scripts/restore-check.sh
#
# DATABASE_URL is the live database: it is only read (row counts), never modified.
# PG_RESTORE may point at a pg_restore matching the server's major version.
set -euo pipefail
PG_RESTORE="${PG_RESTORE:-pg_restore}"

: "${DATABASE_URL:?Set DATABASE_URL}"
source_url="${DATABASE_URL%%\?*}"
server="${source_url%/*}"
DUMP="${DUMP:-$(ls -1t "${BACKUP_DIR:-./backups}"/metal-aluminum-*.dump 2>/dev/null | head -1 || true)}"
[ -n "$DUMP" ] && [ -f "$DUMP" ] || { echo "FAIL: no backup found (set DUMP or BACKUP_DIR)"; exit 1; }

if [ -f "$DUMP.sha256" ]; then
  (cd "$(dirname "$DUMP")" && sha256sum --check --quiet "$(basename "$DUMP").sha256") || { echo "FAIL: checksum mismatch for $DUMP"; exit 1; }
  echo "ok   checksum matches"
fi

scratch="metal_restore_check_$(date -u +%Y%m%d%H%M%S)_$$"
psql -q "$server/postgres" -c "CREATE DATABASE $scratch TEMPLATE template0" >/dev/null
trap 'psql -q "$server/postgres" -c "DROP DATABASE IF EXISTS $scratch" >/dev/null' EXIT
restored="$server/$scratch"

$PG_RESTORE --no-owner --exit-on-error --dbname="$restored" "$DUMP"
echo "ok   restored $(basename "$DUMP") into a scratch database"

repo="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$repo/backend" && DATABASE_URL="$restored?schema=public" npx prisma migrate status 2>&1 | grep -q "Database schema is up to date") \
  || { echo "FAIL: restored database is not at the latest migration"; exit 1; }
echo "ok   schema is at the latest migration"

tables="public.users orders.orders orders.customers orders.quotes production.jobs production.recipes inventory.stock_movements inventory.stock_reservations finance.accounts finance.entries finance.supplier_bills finance.receipts purchasing.purchase_orders purchasing.goods_receipts"
count() { psql -tA "$1" -c "SELECT count(*) FROM $2" 2>/dev/null; }
mismatch=0
for t in $tables; do
  r="$(count "$restored" "$t")"; s="$(count "$source_url" "$t")"
  if [ "$r" = "$s" ]; then printf 'ok   %-28s %s rows\n' "$t" "$r"
  else printf 'note %-28s %s rows in backup, %s now (changed since the backup?)\n' "$t" "$r" "$s"; mismatch=1; fi
done

bad="$(psql -tA "$restored" -c "SELECT count(*) FROM finance.receipts WHERE encode(sha256(data), 'hex') <> sha256")"
[ "$bad" = "0" ] || { echo "FAIL: $bad receipt photos are corrupt in the backup"; exit 1; }
echo "ok   every receipt photo matches its recorded SHA-256"

echo "RESTORE CHECK PASSED$([ $mismatch = 1 ] && echo ' (row counts differ from now: expected if data changed after the backup)')"
