# Hotel Launcher Enterprise

Centralized management for hotel Android TV fleets: authentication and RBAC, live device
monitoring, remote commands, branding, IPTV, app distribution, OTA updates, messaging and analytics.

The platform is built in phases. See [Roadmap status](#roadmap-status) for what is implemented.

## Repository layout

| Path | What it is |
| --- | --- |
| `packages/shared` | TypeScript types, the permission catalog and API/socket contracts shared by server and web admin |
| `apps/backend` | Node.js + Express + Socket.IO REST API (`/api/v1`). Knex with SQLite for development and PostgreSQL for production |
| `apps/frontend` | Web admin: React, TypeScript, Vite, Material UI, React Query, React Hook Form |
| `apps/android-launcher` | Android TV home-screen launcher in Kotlin (Leanback, Retrofit, Room, WorkManager) |
| `e2e/` | Browser end-to-end tests (Playwright) |
| `deploy/` | Production stack: Docker Compose, Caddy (HTTPS), backups, update and restore scripts, Prometheus |
| `docs/` | Architecture, security model, API reference, deployment, testing and performance |

## Quick start (development)

Requirements: Node.js 20.11+ (22 recommended). Android work needs Android Studio or the Android SDK with JDK 17.

```bash
npm install
npm run build -w @hle/shared

# API
cp apps/backend/.env.example apps/backend/.env
# edit apps/backend/.env: set JWT_ACCESS_SECRET (openssl rand -base64 48)
# and BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD for the first administrator
npm run dev:backend        # http://localhost:4000/api/v1/health

# Web admin (proxies /api and /socket.io to the API)
npm run dev:frontend       # http://localhost:5173
```

The first administrator is created on start only when the user table is empty. You can also run
`npm run create-admin -w @hle/backend -- --email you@hotel.com --name "Your Name"`.

### Android TV launcher

```bash
cd apps/android-launcher
./gradlew assembleDebug             # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The launcher ships with the production server address (`hle.serverUrl` in
`apps/android-launcher/gradle.properties`; build with `-Phle.serverUrl=https://tv.hotel.example` to
use another). Admins can change it on the TV under **Server settings** on the home screen; the
launcher tests the address against `/api/v1/health` before saving.

Adding a TV needs no typing. On first start the TV asks the server to be added and shows a short
code such as `K7Q-2MX` on screen. In the web admin, **TV fleet** lists it under *New TVs waiting to
be added* with its model, network address and code; click **Add to hotel**, pick the hotel and room,
and the TV picks it up within seconds. Until then the server gives it no access to anything. A TV
that is factory-reset or removed asks again by itself, and adding it again keeps its history.
(Enrollment codes under Hotels → hotel still work for scripts such as the simulator.) The TV keeps a
Socket.IO connection to the server and sends a heartbeat with health metrics every 30 seconds. Its
home screen shows the hotel's logo, the welcome message in the guest's language, the room number,
guest Wi-Fi and check-out time, and updates within seconds when they change in the web admin.

### Simulated TVs

To see the fleet pages and dashboard with live data without real TVs, create an enrollment code in
the web admin and run:

```bash
npm run simulate-tvs -w @hle/backend -- --code ABCDE-FGHJK --count 25
```

The simulator enrolls virtual TVs through the real API and sends heartbeats over the device socket.
`--hot 1` makes one TV run hot (temperature alerts) and `--flaky 1` makes one drop off periodically.

### Load test

To measure the server with many TVs at once (heartbeats, every TV fetching its settings after a
change, and the busiest web admin reads), against a running backend:

```bash
HLE_ADMIN_PASSWORD=... npm run load-test -w @hle/backend -- --email admin@hotel.local --count 300
```

It makes a "Load test hotel", enrolls the TVs (re-used on later runs) and prints percentiles.
See [docs/performance.md](docs/performance.md) for what it measures and recent results.

## Tests

```bash
npm test -w @hle/backend                 # unit, API and API contract tests on in-memory SQLite
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/hle_test npm test -w @hle/backend   # same suite on PostgreSQL
npm test -w @hle/frontend                # web admin unit tests, and UI tests against a real API server
npm run build && npm run test:e2e        # browser tests (Playwright; once: npx playwright install chromium)
npm run typecheck
```

See [docs/testing.md](docs/testing.md) for each layer, the stress test and coverage. CI
(`.github/workflows/ci.yml`) runs all of them, the backend suite on PostgreSQL 16, a 100-TV stress
test with pass/fail limits, and the Android unit tests, lint and debug APK build.

## Deployment

A release runs on one server with Docker Compose: PostgreSQL, the API, and Caddy serving the web
admin with an automatic Let's Encrypt certificate, plus nightly off-server backups and optional
Prometheus. On a server with Docker:

```bash
curl -L https://github.com/Nardinjo/hotel-launcher-enterprise/releases/download/v1.0.0/hle-deploy-1.0.0.tar.gz | tar -xz
./init-env.sh tv.yourhotel.com it@yourhotel.com admin@yourhotel.com   # .env with fresh secrets
./update.sh 1.0.0                                                      # later: ./update.sh <next version>
```

Pushing a tag such as `v1.0.0` builds the images (amd64 and arm64), the signed launcher APK and a
GitHub release; a configured server is then updated automatically, and rolled back if the new release
is not healthy. See [docs/deployment.md](docs/deployment.md).

## Roadmap status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Authentication, JWT, refresh tokens, roles, permissions, audit log | Done |
| 2 | Dashboard with live fleet status, plus the data behind it: hotels, rooms, TV enrollment, heartbeats and health alerts (parts of phases 3, 4, 5 and 11) | Done |
| 3 | Hotels: guest languages and welcome messages, stay times, guest Wi-Fi, logo and accent colour, room CSV import and export, TV home screen driven by the hotel's settings | Done |
| 4 | Rooms: guest check-in and check-out with stay history, floor map with occupancy and TV status, bulk status changes, TVs greeting the checked-in guest by name in their language | Done |
| 5 | TV fleet: health history charts and connection log with availability, tags with bulk tagging, inventory filters (model, launcher version, tag), CSV export, replacing a broken TV with a new one | Done |
| 6 | Remote commands: reload settings, home, volume and mute, open app, screen off and on, restart and clear app data, sent to one TV, a selection, a tag or a whole hotel, queued for offline TVs, with per-TV results live in the web admin | Done |
| 7 | Branding: shared themes with wallpapers and slideshow, colours, font, clock format and layout, a live TV preview, drafts published as versions with one-click rollback, assigned per hotel | Done |
| 8 | IPTV: shared channel lineups, M3U import and export with dry run and in-place matching, XMLTV programme guide (plain or gzipped), per-hotel assignment, and a live TV player on the TV with channel list, number entry and now/next | Done |
| 9 | Apps: APK upload with manifest reading, preinstalled apps, per-hotel version rollout and rollback, home-screen order and icons, per-TV install status, and silent install on device-owner TVs | Done |
| 10 | OTA: launcher build upload, update campaigns per hotel and tag with staged rollout (5% to 100%), hotel-local install windows, automatic pause after failures, per-TV progress, and silent self-update on device-owner TVs that waits for the home screen | Done |
| 11 | Monitoring: alert rules with per-hotel overrides (offline TVs, hotel outages, temperature, storage, memory), maintenance windows, notifications by signed webhook and email with a delivery log, and an overview of hotel health, alert trends and time to resolve | Done |
| 12 | Remote assistance: see a TV's screen live and use a virtual remote from the web admin, with guest consent for occupied rooms, an on-screen notice, log collection, session history and audit | Done |
| 13 | Media: image and video library, playlists with a live preview, and per-hotel schedules by tag, dates, weekdays and hours that play as full-screen signage or as an idle screensaver, cached on the TV and checked by checksum | Done |
| 14 | Messaging: messages to all TVs, occupied rooms, floors or rooms, now or scheduled, with translations and the guest's name, expiry and withdrawal, delivery and read receipts per TV, templates, messages that leave the TV when the guest checks out, and full-screen emergency broadcasts | Done |
| 15 | Analytics: TVs record live TV viewing and app launches and upload them in batches; reports per hotel and period show viewing hours, active TVs, app launches, occupancy, viewing per TV, message read rate, viewing by day and hour, and the most watched channels and opened apps against the previous period, with CSV export | Done |
| 16 | Administration: system settings changed at run time (platform name and support contact, password length, sign-in length and lockout, history retention, daily backups), API keys for other systems that act for their creator with chosen permissions and hotels, database backups with download, upload and restore, and a system status page | Done |
| 17 | Security hardening: two-step sign-in with an authenticator app and recovery codes (optional or required for everyone, admin reset), encryption at rest for stored secrets with key rotation, a tamper-evident audit log (hash chain with an integrity check), HTTPS enforcement with HSTS, token key rotation, JSON-only writes, a block on common passwords, per-user limits on password and two-step changes, a content security policy for the web admin, and a security overview page | Done |
| 18 | Performance: per-TV and per-user rate limits (a hotel's TVs and staff share one address), cached TV settings with ETags so unchanged settings, channels and guide answer 304 (the launcher keeps an HTTP cache), live fleet changes batched into one socket message a second with compression and patched into the web admin in place, a durable background job queue (alert notifications, hourly clean-ups, daily backup) with retries and a System page view, indexes from a query-plan review, smaller WebP copies of uploaded images for the web admin, pages loaded on demand and virtual tables for long lists, and a load-test tool | Done |
| 19 | Testing: UI tests of the whole web admin against a real API server, browser end-to-end tests on desktop and phone (Playwright), API contract tests (every route documented, authenticated and permission-checked), unit tests (TOTP against the RFC vectors, configuration, time zones), a stress test with pass/fail limits in CI, and coverage floors | Done |
| 20 | Deployment: production images (API, and Caddy with automatic HTTPS from Let's Encrypt), a Docker Compose stack with PostgreSQL, nightly off-server backups with restore, Prometheus metrics and alert rules, an update script that rolls back an unhealthy release, releases from a git tag (multi-arch images, signed launcher APK, notes), deployment over SSH, and a smoke test of the whole stack in CI | Done |

## Documentation

- [Architecture](docs/architecture.md)
- [Security model](docs/security.md)
- [REST API v1](docs/api.md)
- [TV provisioning for remote control](docs/tv-provisioning.md)
- [Deployment](docs/deployment.md)
- [Testing](docs/testing.md)
- [Performance](docs/performance.md)
