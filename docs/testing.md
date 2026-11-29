# Testing

Every layer is tested against the real thing: the API's tests run on SQLite and PostgreSQL, the web
admin's UI tests and the browser tests talk to a real API server on a fresh database, and the stress
test drives that server with virtual TVs over the same API and sockets the launcher uses. Nothing is
mocked except where a test checks what happens when a part fails.

| Layer | Where | What it covers | Run |
| --- | --- | --- | --- |
| Unit | `apps/backend/tests/unit`, `apps/frontend/tests/*.test.ts` | Pure logic: TOTP against the RFC 6238 vectors, configuration checks, error answers, hotel time zones (including clocks that change at midnight), the web admin's formatting and status helpers | `npm test -w @hle/backend`, `npm run test:unit -w @hle/frontend` |
| API and integration | `apps/backend/tests/*.test.ts` | Each feature through HTTP and sockets with Supertest: auth, RBAC and hotel scope, every module, background jobs, the fleet sweep | `npm test -w @hle/backend` (add `TEST_DATABASE_URL=postgres://…` for PostgreSQL) |
| API contract | `apps/backend/tests/api-contract.test.ts` | Read from Express itself: every route is in [the API reference](api.md) and nothing documented is missing; every route except sign-in, health and enrolment refuses anonymous callers, forged tokens and TV keys; every staff route checks a permission | part of the backend suite |
| UI | `apps/frontend/tests/ui` | The whole web admin rendered in jsdom against the real API on a throwaway database: sign-in and two-step sign-in, hotels, users and hotel access, every page in the navigation, themes and channel lineups reaching a TV, guest messages, remote commands answered by a connected TV, API keys, settings, backups, the audit log | `npm run test:ui -w @hle/frontend` |
| End to end | `e2e/` | Playwright in Chromium against the built web admin: live dashboard and TV list over the socket, CSV download, wallpaper upload with WebP copies, dark theme, session refresh and sign-out, the content security policy, and the phone layout | `npm run build && npm run test:e2e` |
| Stress | `apps/backend/scripts/load-test.ts` | 100 TVs (any number) sending heartbeats, all fetching settings at once and revalidating, while a web admin watches and reads, with pass/fail limits | see below |
| Deployment | `apps/backend/scripts/smoke-test.ts`, CI job `docker` | The production images and the whole Docker Compose stack (PostgreSQL, API, Caddy on HTTPS, backups, Prometheus): HTTPS and the redirect to it, security headers, the web admin and deep links, a TV enrolling over a secure socket, metrics scraped by Prometheus, an off-server backup restored, and a broken release rolled back by `update.sh` | see below |
| Android | `apps/android-launcher/app/src/test` | The launcher's plans and parsers (commands, apps, guide, usage, enrolment, HTTP cache) | `./gradlew testDebugUnitTest` |

## The throwaway API server

`npm run test-server -w @hle/backend` starts the real API on a new SQLite database (or a new
PostgreSQL schema with `TEST_DATABASE_URL`) in a temporary folder, with an administrator from
`TEST_ADMIN_EMAIL` and `TEST_ADMIN_PASSWORD`. The UI tests start one on port 4610, Playwright one on
port 4620, and the stress test one on 4640. `NODE_ENV` defaults to `test`, which turns rate limits off;
the stress test runs it with `NODE_ENV=production` to keep them.

Test data is made through the API with the shared helpers in `apps/backend/scripts/lib`
(`AdminClient`, `fixtures.ts`, `tv-client.ts`), which the load test and the TV simulator use too.

## Stress test

```bash
PORT=4640 NODE_ENV=production COOKIE_SECURE=true FORCE_HTTPS=false TEST_ADMIN_PASSWORD=Stress-Admin-Password-2026 \
  npm run test-server -w @hle/backend &
HLE_ADMIN_PASSWORD=Stress-Admin-Password-2026 npm run load-test -w @hle/backend -- \
  --server http://localhost:4640 --email admin@hotel.test --count 100 --duration 30 \
  --check --max-heartbeat-p95 250 --max-settings-p95 3000 --max-read-p95 500 --max-admin-messages 3
```

`--check` fails the run on any failed heartbeat, settings fetch or admin read, or a revalidation that
was not answered 304. The limits are set for a shared CI runner; see [performance](performance.md) for
what the numbers look like on a quiet machine.

## Coverage

`npm run test:coverage` in `apps/backend` and `apps/frontend` writes `coverage/` and fails below a
floor set just under today's numbers (backend 92% of lines, web admin 44% of lines), so coverage can
only go up. CI keeps the reports as an artifact.

## In CI

`.github/workflows/ci.yml` runs, on every pull request: type checks; backend and web admin tests with
coverage; the backend suite again on PostgreSQL 16; the Playwright tests (report and traces kept on
failure); the stress test (results kept); and the Android unit tests, lint and APK build.

## Deployment

The CI job `docker` builds both production images, starts the stack from `deploy/` with a `.env` from
`init-env.sh` and `SITE_ADDRESS=localhost` (Caddy's own certificate authority, which the test then
trusts), and runs the smoke test through the front door. It checks that Prometheus scrapes the API,
takes an off-server backup and restores it, and then asks `update.sh` to move to a release that cannot
start: the script must roll back by itself and leave the stack healthy. To run the smoke test against
any deployment, see [deployment](deployment.md#checking-a-deployment). The Android job also builds the
minified release APK, so R8 rules are checked on every pull request.
