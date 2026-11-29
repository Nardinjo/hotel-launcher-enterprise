#!/bin/sh
# Off-server backups, run by the "backup" service. Each run writes to /target (BACKUP_TARGET in .env:
# mount another disk or a network share there):
#   db-<UTC time>.dump        the whole PostgreSQL database (pg_dump custom format; ./restore.sh reads it)
#   files-<UTC time>.tar.gz   uploaded media, apps, launcher builds and the platform's own backups
# and removes runs older than BACKUP_KEEP_DAYS.
#   backup.sh now        one backup, then exit (docker compose run --rm backup now)
#   backup.sh schedule   one every day at BACKUP_TIME (HH:MM, UTC)
set -eu
# Backups hold password hashes and encrypted secrets: readable by their owner only.
umask 077
TARGET=/target
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
AT=${BACKUP_TIME:-03:30}

log() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) backup: $*"; }

run_once() {
  stamp=$(date -u +%Y%m%d-%H%M%S)
  work="$TARGET/.partial-$stamp"
  mkdir -p "$work"
  # Written aside first, so a half-written file never looks like a backup.
  pg_dump --format=custom --no-owner --no-privileges --file "$work/db-$stamp.dump"
  tar -czf "$work/files-$stamp.tar.gz" -C /data .
  mv "$work/db-$stamp.dump" "$work/files-$stamp.tar.gz" "$TARGET/"
  rmdir "$work"
  find "$TARGET" -maxdepth 1 \( -name 'db-*.dump' -o -name 'files-*.tar.gz' \) -mtime "+$KEEP_DAYS" -exec rm -f {} +
  log "wrote db-$stamp.dump ($(du -h "$TARGET/db-$stamp.dump" | cut -f1)) and files-$stamp.tar.gz ($(du -h "$TARGET/files-$stamp.tar.gz" | cut -f1)) to the backup target"
}

seconds_until() {
  now=$(date -u +%s)
  next=$(date -u -d "$1" +%s)
  [ "$next" -le "$now" ] && next=$((next + 86400))
  echo $((next - now))
}

case "${1:-now}" in
  now)
    run_once
    ;;
  schedule)
    echo "$AT" | grep -Eq '^([01][0-9]|2[0-3]):[0-5][0-9]$' || { log "BACKUP_TIME must be HH:MM (UTC), not '$AT'"; exit 1; }
    log "daily at $AT UTC to the backup target, keeping $KEEP_DAYS days"
    while true; do
      sleep "$(seconds_until "$AT")"
      # A failed night is logged and tried again the next night; the service keeps running.
      run_once || log "FAILED; see the lines above"
      rm -rf "$TARGET"/.partial-* 2>/dev/null || true
    done
    ;;
  *)
    echo "Usage: backup.sh now|schedule" >&2
    exit 2
    ;;
esac
