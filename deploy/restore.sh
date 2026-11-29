#!/bin/sh
# Puts the server back to an off-server backup made by the backup service.
#   ./restore.sh backups/db-20261129-033000.dump [backups/files-20261129-033000.tar.gz]
# The API and web admin are stopped while it runs; everything in the database is replaced.
set -eu
cd "$(dirname "$0")"
dump=${1:?Usage: ./restore.sh <db-….dump> [files-….tar.gz]}
files=${2:-}
[ -f "$dump" ] || { echo "No such file: $dump" >&2; exit 1; }
[ -z "$files" ] || [ -f "$files" ] || { echo "No such file: $files" >&2; exit 1; }

echo "This replaces the database${files:+ and uploaded files} with the backup. Type RESTORE to go on:"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "Nothing changed."; exit 1; }

dir=$(cd "$(dirname "$dump")" && pwd)
docker compose stop web api
docker compose up -d --wait db
docker compose run --rm --no-deps -T -v "$dir:/restore:ro" --entrypoint pg_restore backup \
  --clean --if-exists --no-owner --no-privileges --single-transaction -d hle "/restore/$(basename "$dump")"
echo "Database restored from $dump"

if [ -n "$files" ]; then
  fdir=$(cd "$(dirname "$files")" && pwd)
  # As root: backups are readable by their owner only. The files go back to the API's user.
  docker compose run --rm --no-deps -T --user root -v "$fdir:/restore:ro" --entrypoint sh api -c \
    "find /data -mindepth 1 -delete && tar -xzf '/restore/$(basename "$files")' -C /data && chown -R node:node /data"
  echo "Uploaded files restored from $files"
fi

docker compose up -d --wait
echo "Restored. The API and web admin are running again."
