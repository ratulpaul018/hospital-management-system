#!/bin/sh
# Backs up or restores the "public" schema (all clinic data). Sign-in accounts live in Supabase Auth and are not included.
set -eu
umask 077
if [ "${1:-}" = "restore" ]; then
  file="${2:?Give the backup file, for example /backups/2026-01-31-0200.dump}"
  pg_restore --list "$file" > /dev/null
  pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error --schema=public -d "$DATABASE_URL" "$file"
  echo "Restored $file"
else
  file="/backups/$(date -u +%Y-%m-%d-%H%M%S).dump"
  pg_dump "$DATABASE_URL" --format=custom --no-owner --schema=public --file="$file.part"
  mv "$file.part" "$file"
  echo "Wrote $file"
fi
