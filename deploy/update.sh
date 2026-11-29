#!/bin/sh
# Moves the server to another release, and back again if it does not come up healthy.
#   ./update.sh 1.4.0     a release (git tag v1.4.0), or "latest"
#   UPDATE_PULL=0 ./update.sh local   images built on this server (docker-compose.build.yml), not pulled
# Steps: pull the images, take a backup, start the new release and wait for its health checks.
# If they fail, the previous release is started again. A release that changed the database cannot
# run the old code: then restore the backup taken here (the script prints the command).
set -eu
cd "$(dirname "$0")"
new=${1:?Usage: ./update.sh <version>   e.g. 1.4.0 or latest}
[ -f .env ] || { echo ".env is missing: run ./init-env.sh first" >&2; exit 1; }
old=$(sed -n 's/^HLE_VERSION=//p' .env | tail -1)
old=${old:-latest}
WAIT=${UPDATE_WAIT_SECONDS:-180}

set_version() {
  if grep -q '^HLE_VERSION=' .env; then sed -i "s/^HLE_VERSION=.*/HLE_VERSION=$1/" .env; else echo "HLE_VERSION=$1" >> .env; fi
}

if [ "${UPDATE_PULL:-1}" != 0 ]; then
  echo "Pulling $new"
  HLE_VERSION=$new docker compose pull api web
fi
target=$(sed -n 's/^BACKUP_TARGET=//p' .env | tail -1)
target=${target:-./backups}

first_run=true
docker compose ps --status running --quiet db | grep -q . && first_run=false
if [ "$first_run" = false ]; then
  echo "Backing up before the update"
  docker compose run --rm -T backup now
  dump=$(ls -1t "$target"/db-*.dump 2>/dev/null | head -1 || true)
fi

set_version "$new"
if docker compose up -d --wait --wait-timeout "$WAIT"; then
  echo "Release $new is up and healthy (was $old)."
  docker image prune -f >/dev/null 2>&1 || true
  exit 0
fi

echo "Release $new did not become healthy. Logs:" >&2
docker compose logs --tail 60 api web >&2 || true
echo "Starting $old again." >&2
set_version "$old"
if docker compose up -d --wait --wait-timeout "$WAIT"; then
  echo "Back on $old. Release $new was not kept." >&2
else
  echo "$old did not start either; the new release probably changed the database." >&2
  [ -n "${dump:-}" ] && echo "Restore the backup taken just now: ./restore.sh $dump" >&2
fi
exit 1
