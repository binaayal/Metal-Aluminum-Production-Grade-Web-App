#!/usr/bin/env bash
# Daily logical backup of the whole database: every schema, including receipt photos
# (stored in finance.receipts). system.md Phase 1 "Operations"; requirements NFR-3.2.
#
#   DATABASE_URL=postgresql://... BACKUP_DIR=/var/backups/metal [RETENTION_DAYS=90] scripts/backup-db.sh
#
# Writes metal-aluminum-<UTC timestamp>.dump (+ .sha256), verifies it can be read, and
# deletes this script's own backups older than RETENTION_DAYS. Exits non-zero on any
# failure so a scheduler can alert.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-90}"
url="${DATABASE_URL%%\?*}" # pg_dump rejects Prisma's ?schema=... parameter

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/metal-aluminum-$stamp.dump"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

pg_dump --format=custom --no-owner --file="$partial" "$url"
# A dump that pg_restore can't list is not a backup
pg_restore --list "$partial" >/dev/null
mv "$partial" "$file"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$file")" >"$(basename "$file").sha256")

# Retention: only files this script created, only in BACKUP_DIR
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'metal-aluminum-*.dump*' -mtime +"$RETENTION_DAYS" -print -delete | sed 's/^/expired: /'

echo "backup ok: $file ($(du -h "$file" | cut -f1)), keeping $RETENTION_DAYS days"
