# Performance

How the platform stays fast with many hotels and thousands of TVs, and how to measure it.

## What does what

| Area | How |
| --- | --- |
| TV settings | The hotel-wide part of `/device/config` (hotel, theme, apps, channel lineup) is cached per hotel for 60 s and dropped as soon as the hotel's TVs are told to reload, so after a change every TV of a hotel shares one load. The rest (room, guest, messages, update, signage) is per TV, from the TV row authentication already loaded: 7 queries instead of 10. |
| Revalidation | `/device/config`, `/device/channels` and `/device/epg` send a strong `ETag` and `Cache-Control: private, no-cache`. A TV that has the current version gets `304` with no body; the launcher's OkHttp cache sends `If-None-Match` and hands the stored copy to the app. Most reloads after a change notice concern other TVs' rooms or messages and come back 304. |
| Live fleet | Heartbeats no longer send one socket message each to every web admin. TV changes are gathered for one second (`DEVICE_PUBLISH_WINDOW_MS`), loaded in one query and sent as one `deviceUpdates` batch per room. Socket.IO compresses messages over 1 KB (`perMessageDeflate`). The web admin patches the TVs into its cached lists in place and refetches lists, counts and the dashboard only when a TV's status changes. |
| Heartbeats | Health alerts are checked with one query (`AlertService.syncDevice`) instead of one per alert type, and unresolved alerts are found through the status index (`status IN ('open','acknowledged')`, not `<> 'resolved'`). |
| Rate limits | Counted per caller, not per address: 120 requests a minute per TV, 600 per user or API key, 300 per address before sign-in, and 600 failed requests per address across the API. A hotel's TVs and staff usually share one public address, and a per-address limit throttled the whole hotel after a hotel-wide change. |
| Background jobs | `background_jobs` is a durable queue: alert notifications, the hourly clean-ups and the daily backup run there, retry with a delay, survive a restart and show on the System page with a "Run again" for failed ones. Several server instances share it: PostgreSQL hands each job to one of them (`FOR UPDATE SKIP LOCKED`) and scheduled work has a unique key per hour. |
| Indexes | Every query the test suite runs was checked with `EXPLAIN QUERY PLAN`. Migration 18 adds the indexes for foreign keys that had none (deleting a room scanned all viewing data, deleting an alert all notification records) and for the lookups that scanned. |
| Images | `/media/<file>?w=<width>` answers with a smaller copy at one of `IMAGE_VARIANT_WIDTHS`, as WebP when the browser takes it, made once and kept under `media/.variants/` (removed hourly once its image is gone). The web admin asks for them with `srcset`; TVs keep the full-size files. |
| Compression | API responses are compressed with Brotli or gzip (`compression`), sockets with permessage-deflate. |
| Web admin | Every page is its own chunk, loaded when first opened. Tables that can hold thousands of rows (channel lineups, app installs, update campaigns, message recipients) render only the rows in view once they pass 100 rows. |

## Load test

```bash
HLE_ADMIN_PASSWORD=... npm run load-test -w @hle/backend -- --email admin@hotel.local --count 200 --duration 30
```

It signs in, makes a "Load test hotel" with an enrollment code, enrolls the TVs (kept in
`load-test-tvs.json` in the temp folder and re-used), connects them all, and then:

1. sends a heartbeat from every TV every `--interval` seconds (5 by default, six times faster than
   real TVs) for `--duration` seconds, while a web admin listens on the fleet socket;
2. has every TV fetch `/device/config` at the same moment, then again with the ETag it got;
3. times the busiest web admin reads 20 times each.

### Results

200 TVs against the development server (SQLite, `tsx watch`, pretty logs), one machine, before
and after this phase:

| | Before | After |
| --- | --- | --- |
| Heartbeat answer, p50 / p95 | 2.3 / 4.0 ms | 2.4 / 4.3 ms |
| Socket messages to each web admin | 47 a second | 1 a second |
| Every TV fetches settings at once, p50 / p95 | 345 / 599 ms | 261 / 432 ms |
| Same, revalidating | 195 × 200, 5 × 429 | 200 × 304 |
| Web admin reads during the test (TV list, dashboard, alerts, audit log) | all 429, rate limited | 2–6 ms p50, none refused |

The settings fetch is bound by SQLite's single connection; PostgreSQL serves it in parallel. The
web admin rows were refused before because TVs and staff were counted against one address.
