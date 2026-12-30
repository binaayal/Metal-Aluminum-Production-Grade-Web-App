#!/usr/bin/env bash
# Daily logical backup of the whole database: every schema, including receipt photos
# (stored in finance.receipts). system.md Phase 1 "Operations"; requirements NFR-3.2.
#
#   DATABASE_URL=postgresql://... BACKUP_DIR=/var/backups/metal [RETENTION_DAYS=90] scripts/backup-db.sh
#
# Writes metal-aluminum-<UTC timestamp>.dump (+ .sha256), verifies it can be read, and
# deletes this script's own backups older than RETENTION_DAYS. Exits non-zero on any
# failure so a scheduler can alert.
#
# pg_dump's major version must match the server's: a newer pg_dump writes settings an
# older server rejects on restore. Point PG_DUMP / PG_RESTORE at matching binaries if
# needed, e.g. PG_DUMP=/usr/lib/postgresql/16/bin/pg_dump (a command line also works).
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-90}"
url="${DATABASE_URL%%\?*}" # pg_dump rejects Prisma's ?schema=... parameter
PG_DUMP="${PG_DUMP:-pg_dump}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"

server_major="$(psql -tA "$url" -c 'SHOW server_version_num' | awk '{print int($1 / 10000)}')"
dump_major="$($PG_DUMP --version | grep -oE '[0-9]+' | head -1)"
if [ "$dump_major" != "$server_major" ]; then
  echo "FAIL: pg_dump $dump_major does not match the server's PostgreSQL $server_major." >&2
  echo "      Its dumps may not restore into this server. Set PG_DUMP and PG_RESTORE to version $server_major." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/metal-aluminum-$stamp.dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

$PG_DUMP --format=custom --no-owner --file="$partial" "$url"
# A dump that pg_restore can't list is not a backup
$PG_RESTORE --list "$partial" >/dev/null
mv "$partial" "$file"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$file")" >"$(basename "$file").sha256")

# Retention: only files this script created, only in BACKUP_DIR
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'metal-aluminum-*.dump*' -mtime +"$RETENTION_DAYS" -print -delete | sed 's/^/expired: /'

echo "backup ok: $file ($(du -h "$file" | cut -f1)), keeping $RETENTION_DAYS days"
