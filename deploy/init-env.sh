#!/bin/sh
# Writes .env for a new server, with fresh random secrets.
#   ./init-env.sh <address> <email for Let's Encrypt> [first admin email]
#   ./init-env.sh tv.yourhotel.com it@yourhotel.com admin@yourhotel.com
# The address must already point (DNS) at this server, with ports 80 and 443 open.
set -eu
cd "$(dirname "$0")"
usage="Usage: ./init-env.sh <address> <email for certificate notices> [first admin email]"
[ $# -ge 2 ] || { echo "$usage" >&2; exit 2; }
site=$1
acme=$2
admin=${3:-}
[ -f .env ] && { echo ".env already exists; it holds this server's keys, so it is not replaced." >&2; exit 1; }

rand_b64() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }
rand_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

admin_password=""
[ -n "$admin" ] && admin_password="$(rand_hex 9)-Aa1"

sed \
  -e "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$site|" \
  -e "s|^ACME_EMAIL=.*|ACME_EMAIL=$acme|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand_hex 24)|" \
  -e "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=$(rand_b64 48)|" \
  -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(rand_b64 32)|" \
  -e "s|^METRICS_TOKEN=.*|METRICS_TOKEN=$(rand_hex 32)|" \
  -e "s|^BOOTSTRAP_ADMIN_EMAIL=.*|BOOTSTRAP_ADMIN_EMAIL=$admin|" \
  -e "s|^BOOTSTRAP_ADMIN_PASSWORD=.*|BOOTSTRAP_ADMIN_PASSWORD=$admin_password|" \
  .env.example > .env
chmod 600 .env
echo "Wrote .env for https://$site"
echo "Keep a copy of .env somewhere safe: without DATA_ENCRYPTION_KEY, stored secrets cannot be read, also from backups."
if [ -n "$admin" ]; then
  echo "First administrator: $admin, password $admin_password"
  echo "After the first start, sign in, change the password under Account and set up two-step sign-in,"
  echo "then empty BOOTSTRAP_ADMIN_PASSWORD in .env (it is only used while the platform has no users)."
fi
