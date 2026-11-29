#!/bin/sh
# Starts the API, or runs one of its maintenance commands:
#   serve (default)          run the API; migrations run on start
#   migrate | rollback | seed
#   create-admin --email you@hotel.com --name "Your Name"   (password from ADMIN_PASSWORD or a prompt; use docker compose run -it)
#   add-launcher-build /path/launcher.apk [--notes text]   list a launcher APK under Launcher updates
set -eu
cd /app/apps/backend
case "${1:-serve}" in
  serve) exec node --enable-source-maps dist/server.js ;;
  migrate | rollback | seed | create-admin | add-launcher-build) exec node dist/database/cli.js "$@" ;;
  *) exec "$@" ;;
esac
