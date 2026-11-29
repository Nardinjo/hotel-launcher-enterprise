# Deployment

One server runs the whole platform with Docker Compose: PostgreSQL, the API, and Caddy in front of
it. Caddy serves the web admin, gets and renews the HTTPS certificate from Let's Encrypt by itself,
and passes the API, the TV sockets and media through to the API. TVs and staff use the same address.

```
            internet (80, 443)
                   │
   ┌───────────────▼────────────────┐
   │ web: Caddy                     │  HTTPS (Let's Encrypt), HTTP → HTTPS, security headers,
   │  /            web admin files  │  web admin with deep links
   │  /api /socket.io /media ──────────► api: Node.js ──► db: PostgreSQL 16
   └────────────────────────────────┘      │  /data: media, apps, launcher builds, platform backups
                                           │
                          backup: nightly pg_dump + files ──► BACKUP_TARGET (another disk or share)
                          prometheus (optional): scrapes /api/v1/metrics, 127.0.0.1:9090 only
```

Everything for the server is in [`deploy/`](../deploy); a release also attaches it as
`hle-deploy-<version>.tar.gz`.

| File | What it is |
| --- | --- |
| `docker-compose.yml` | The stack: `db`, `api`, `web`, `backup`, and `prometheus` (profile `monitoring`) |
| `.env.example` | The server's settings; `init-env.sh` turns it into `.env` with fresh secrets |
| `update.sh` | Moves to another release; rolls back by itself when the new one is not healthy |
| `backup.sh`, `restore.sh` | Off-server backups (run by the `backup` service) and putting one back |
| `prometheus.yml`, `alerts.yml` | Prometheus scraping the API, and alert rules for the server |
| `docker-compose.build.yml` | Builds the images from a checkout instead of pulling them |
| `Caddyfile`, `api-entrypoint.sh` | Built into the images |

## A new server

You need a Linux server (x86-64 or ARM64) with Docker Engine and the Compose plugin, 2 CPUs and
4 GB of memory for a few thousand TVs, a DNS name pointing at it, and ports 80 and 443 open to the
internet (Let's Encrypt checks the name over them). TVs must be able to reach that address.

```sh
mkdir -p /opt/hle && cd /opt/hle
curl -L https://github.com/Nardinjo/hotel-launcher-enterprise/releases/download/v1.0.0/hle-deploy-1.0.0.tar.gz | tar -xz
./init-env.sh tv.yourhotel.com it@yourhotel.com admin@yourhotel.com
./update.sh 1.0.0
```

`init-env.sh` writes `.env` with random secrets (database password, token key, encryption key,
metrics token) and a first administrator with a random password, which it prints once. Keep a copy
of `.env` somewhere safe: without `DATA_ENCRYPTION_KEY`, stored secrets (guest Wi-Fi passwords,
webhook keys, authenticator secrets) cannot be read, also from backups. After the first sign-in,
change the administrator's password under Account, set up two-step sign-in, and empty
`BOOTSTRAP_ADMIN_PASSWORD` in `.env`.

Set `hle.serverUrl=https://tv.yourhotel.com` in `apps/android-launcher/gradle.properties` before
building the launcher (or change it on a TV under **Server settings**). New TVs then show up under
**TV fleet → New TVs waiting to be added**; add them as in the [README](../README.md#android-tv-launcher).

### Settings

`.env` holds the server's settings; every API setting from
[`apps/backend/.env.example`](../apps/backend/.env.example) can be added there too. Compose sets the
ones that follow from the stack itself: `NODE_ENV=production`, PostgreSQL, `TRUST_PROXY=1`, secure
cookies, `CORS_ORIGINS` and `ADMIN_URL` from `SITE_ADDRESS`. The API checks its settings on start
and stops with a list of every problem (for example a missing encryption key or a token key that
looks like a placeholder); `docker compose logs api` shows it.

| Setting | Default | Meaning |
| --- | --- | --- |
| `SITE_ADDRESS` | | The public name. `localhost` gets Caddy's own local certificate (for trying it out) |
| `ACME_EMAIL` | | Let's Encrypt writes here about the certificate |
| `HLE_VERSION` | `latest` | The release running; `update.sh` changes it |
| `HLE_REGISTRY` | `ghcr.io/nardinjo/hotel-launcher-enterprise` | Where the images come from |
| `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`, `DATA_ENCRYPTION_KEY`, `METRICS_TOKEN` | generated | Secrets |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_NAME` | | First administrator, created only while there are no users |
| `SMTP_URL`, `SMTP_FROM` | | Email alerts |
| `BACKUP_TARGET`, `BACKUP_TIME`, `BACKUP_KEEP_DAYS` | `./backups`, `03:30` (UTC), `14` | Off-server backups |
| `HTTP_PORT`, `HTTPS_PORT` | `80`, `443` | Host ports |

## HTTPS

Caddy gets a certificate for `SITE_ADDRESS` from Let's Encrypt on first start and renews it before
it expires; certificates live in the `caddy-data` volume, so keep that volume. Plain HTTP is sent to
HTTPS with a 308. Every response carries `Strict-Transport-Security` (a year), `nosniff`,
`Referrer-Policy: no-referrer` and `frame-ancestors 'none'`; the rest of the web admin's content
security policy is in the page itself. The API enforces HTTPS too (`FORCE_HTTPS`, on in production)
and sees the client's address and scheme from Caddy (`TRUST_PROXY=1`), so rate limits and the audit
log use the real client address.

Built files under `/assets/` are cached for a year (their names change with their content); the page
itself is checked on every load, so a new release reaches browsers at once. Source maps are left out
of the image. Uploads have no size limit at the proxy; the API sets its own (25 MB images, 1 GB
videos, APKs).

Android 7.1.1 and later trust Let's Encrypt certificates. A TV on Android 7.0 needs a certificate
from another authority: put Caddy's `tls` directive with your own certificate in `deploy/Caddyfile`
and build the web image (see [building from source](#building-from-source)).

## Releases

Releases are made by pushing a tag:

```sh
git tag v1.4.0 && git push origin v1.4.0        # v1.4.0-rc.1 for a pre-release
```

[`release.yml`](../.github/workflows/release.yml) then:

1. Builds the `api` and `web` images for linux/amd64 and linux/arm64 and pushes them to
   `ghcr.io/nardinjo/hotel-launcher-enterprise/{api,web}` as `1.4.0`, `1.4` and `latest`
   (pre-releases only get their own tag). The API reports the version and commit at `/api/v1/health`.
2. Builds the launcher release APK, signed with the release key, as version `1.4.0` with a version
   code that always grows (`1.4.0-rc.1` < `1.4.0-rc.2` < `1.4.0` < `1.4.1`), so OTA can update TVs.
3. Publishes a GitHub release with notes generated from the merged pull requests, the APK, the server
   files and their SHA-256 sums.

The first time, make the two container packages public (GitHub > Packages > package settings), or
log the server in to `ghcr.io` with a token that can read packages.

### Launcher signing key

Android installs an update only when it is signed with the same key as the installed app, so every
release must use one key, kept safe for as long as the TVs are in use. Create it once:

```sh
keytool -genkeypair -v -keystore hle-release.keystore -alias hle -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 hle-release.keystore    # the value for HLE_KEYSTORE_BASE64
```

and add the repository secrets `HLE_KEYSTORE_BASE64`, `HLE_KEYSTORE_PASSWORD`, `HLE_KEY_ALIAS` and
`HLE_KEY_PASSWORD`. Without them a release still publishes the images and server files, says in its
log that it has no APK, and attaches none. Locally, set `HLE_KEYSTORE_FILE` and the three passwords
before `./gradlew assembleRelease`.

## Updating

```sh
./update.sh 1.4.0
```

It pulls the release, takes a backup (database dump and files, in `BACKUP_TARGET`), starts the new
release and waits until every service passes its health check. If one does not within three minutes
(`UPDATE_WAIT_SECONDS`), it prints the logs and starts the previous release again. Database
migrations run when the API starts. A release whose migrations ran cannot be undone by starting the
old code, which refuses a database newer than it knows; then the script prints the
`./restore.sh` command for the backup it just took.

Each release's API image carries that release's signed TV launcher. When the API starts, it lists it
under **Launcher updates** (once; a version already there is left alone), so after `./update.sh` you only
start a campaign there to move the TVs to it. To list another launcher APK by hand:
`docker compose run --rm -v "$PWD/launcher.apk:/tmp/launcher.apk:ro" api add-launcher-build /tmp/launcher.apk`.

TVs keep their sockets through the restart: they reconnect within seconds, and Caddy holds new
connections for up to 10 s while the API comes back.

### Automatic deployment

[`deploy.yml`](../.github/workflows/deploy.yml) runs `update.sh` on the server over SSH after every
release (not pre-releases), or by hand from Actions > Deploy with any version. It copies that
release's server files (not `.env`), logs the server in to the registry with the job's token, updates,
and then checks that the public address answers with the new version. It stays off until these are
set, under Settings > Secrets and variables > Actions (use an environment named `production` to
require an approval before each deployment):

| Name | Kind | Value |
| --- | --- | --- |
| `DEPLOY_HOST` | variable | The server's name or address |
| `DEPLOY_URL` | variable | `https://tv.yourhotel.com` |
| `DEPLOY_USER`, `DEPLOY_PATH` | variables | Default `deploy` and `/opt/hle`; the user must be in the `docker` group |
| `DEPLOY_SSH_KEY` | secret | A private key whose public key is in that user's `~/.ssh/authorized_keys` |
| `DEPLOY_KNOWN_HOSTS` | secret | The server's host key line, from `ssh-keyscan <host>` (checked, never skipped) |

## Backups

There are two kinds, and you want both:

- **In the platform** (Administration > Backups): database backups the web admin can make, download,
  upload and restore, and a daily one if turned on. They stay on the server, in the `app-data` volume.
- **Off the server** (the `backup` service): every day at `BACKUP_TIME` (UTC), a PostgreSQL dump
  (`db-<time>.dump`) and an archive of everything in `/data` (`files-<time>.tar.gz`: media, apps,
  launcher builds and the platform's own backups), written to `BACKUP_TARGET` and kept for
  `BACKUP_KEEP_DAYS`. Mount another disk or a network share there; a backup on the same disk does
  not survive the disk. Files are readable by their owner only. One now:
  `docker compose run --rm backup now`.

To put the server back to an off-server backup (it asks you to type `RESTORE`):

```sh
./restore.sh backups/db-20261129-033000.dump backups/files-20261129-033000.tar.gz
```

It stops the API and web admin, replaces the database, replaces the files if given, and starts
everything again. On a new server, copy `.env` from the old one first: the encryption key in it is
needed to read the restored secrets.

## Monitoring

- **Health checks**: Docker checks each service (API readiness including the database, Caddy, and
  PostgreSQL) and restarts a service that exits; Caddy sends no traffic to an API that is not ready. `docker compose ps` shows them. Load balancers and uptime
  monitors can use `https://<address>/api/v1/health/ready`.
- **Metrics**: `GET /api/v1/metrics` answers in the Prometheus format with `Authorization: Bearer
  <METRICS_TOKEN>`: requests by route pattern and status, response times, TVs online, warning and
  offline, live TV and web admin connections, active alerts, background jobs (queued, running,
  failed, how far behind), the newest backup, the release (`hle_build_info`) and the process's memory,
  CPU and event loop. Without `METRICS_TOKEN` it is off.
- **Prometheus**: `docker compose --profile monitoring up -d` adds Prometheus, scraping the API every
  15 s and keeping 30 days (`PROMETHEUS_RETENTION`). It listens on `127.0.0.1:9090` only; open it
  with `ssh -L 9090:localhost:9090 <server>`. [`alerts.yml`](../deploy/alerts.yml) has rules for the
  API or database being down, server errors over 5%, slow responses, failing or late background
  jobs, no backup for a day, and high memory; add an Alertmanager to have them sent. Alerts about TVs
  and hotels stay in the web admin (Monitoring), which sends them by email and webhook.
- **Logs**: JSON on standard output, rotated by Docker (5 files of 10 MB per service):
  `docker compose logs -f api`.

The API runs as one process: the TV sockets, command delivery and remote assistance live in it.
That process carries a few thousand TVs (see [performance](performance.md)); several API processes
behind one address are not supported.

## Building from source

```sh
cd deploy
HLE_VERSION=local docker compose -f docker-compose.yml -f docker-compose.build.yml build
UPDATE_PULL=0 ./update.sh local
```

The `Dockerfile` at the root has two targets from one build: `api` (Node.js 22, only the API's
production dependencies, running as the `node` user, data in `/data`) and `web` (Caddy with the
built web admin). Behind a proxy that re-signs TLS, pass its certificate authority to the build with
`--secret id=npm_ca,src=ca.pem`. The API image also runs the maintenance commands:
`docker compose run --rm api migrate` (or `rollback`, `seed`,
`create-admin --email you@hotel.com --name "Your Name"`).

## Checking a deployment

`npm run smoke-test -w @hle/backend` checks a running deployment through its public address: health
and version, HTTP to HTTPS, the security headers, the web admin and its deep links, API errors
staying JSON, an administrator signing in, a TV enrolling, connecting over a secure socket and
showing as online, and the metrics. CI runs it against the whole Compose stack on every pull
request (see [testing](testing.md#deployment)), then backs up and restores that stack and checks
that a broken release is rolled back.

```sh
HLE_ADMIN_PASSWORD=… HLE_METRICS_TOKEN=… npm run smoke-test -w @hle/backend -- \
  --server https://tv.yourhotel.com --email admin@yourhotel.com --expect-version 1.4.0 --cleanup
```

It makes a "Smoke test" hotel with one TV; `--cleanup` deletes them at the end.
