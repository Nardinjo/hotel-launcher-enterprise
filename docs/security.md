# Security model

## Authentication

- **Passwords** are hashed with Argon2id (19 MiB, t=2). Hashes are upgraded transparently on login when parameters change. Policy: at least the configured minimum (12 by default, 10 to 64 in System settings) and at most 128 characters, with upper, lower and digit (`packages/shared/src/api.ts`).
- **Login** returns the same error for unknown emails and wrong passwords, and spends equal time on both. After the configured number of failures (System settings; `LOGIN_MAX_FAILED_ATTEMPTS` is the starting value) the account locks for the configured time (`LOGIN_LOCKOUT_MINUTES`); administrators can unlock it. Login is also rate limited per IP.
- **Access tokens** are HS256 JWTs (default 15 minutes) carrying only the user id and session id. They are held in memory by the web admin, never in storage.
- **Refresh tokens** are 384-bit random values, stored only as SHA-256 hashes, delivered in an `HttpOnly; SameSite=Strict` cookie scoped to `/api/v1/auth`. Every refresh rotates the token. Presenting an already-rotated token more than 15 seconds after rotation is treated as theft: the whole session is revoked and the event is audited. Within 15 seconds it is treated as a concurrent refresh from another tab and answered with `REFRESH_RACE` so the client retries with the new cookie.
- **CSRF**: the two cookie-authenticated endpoints (`/auth/refresh`, `/auth/logout`) require a double-submit `X-CSRF-Token` header matching the `hle_csrf` cookie. All other endpoints use the `Authorization` header and are not CSRF-exposed.
- **Immediate revocation**: every request resolves the user and session from the database (cached ≤10 s, invalidated instantly on the same node). Disabling a user, resetting a password, logging out or revoking a session ends access and disconnects that session's sockets.
- **Forced password change**: users created or reset with "must change password" can only reach `/auth/*` until they change it, and the admin socket refuses them too.
- **Common passwords** are refused even when they meet the character rules: a common word (password, welcome, hotel, admin, seasons, keyboard rows…) with capitals, look-alike characters (P@ssw0rd) or numbers and symbols at the ends.
- **Two-step sign-in** (TOTP, RFC 6238: HMAC-SHA1, 6 digits, 30 s, one step of drift either way) with any authenticator app. After the password, login returns a 5-minute challenge token (a JWT with its own audience, bound to the password's change time) instead of a session; the session is issued only for a valid code. Each code works once: the last accepted time step is stored and older or equal steps are refused. Ten recovery codes (50 bits each) are stored as SHA-256 hashes and work once. Wrong codes count towards the same lockout as wrong passwords. Turning it on or off and new recovery codes need the password again, and are rate limited per user (20 per 15 minutes). Secrets are stored encrypted. System settings can require it for everyone: users without it then reach only `/auth/*` until they set it up (API keys are not affected, since a key never signs in); only someone who uses it can turn the requirement on. An administrator can reset another user's two-step sign-in (lost phone), under the same rules as a password reset; it ends that user's sessions.
- **Token signing key rotation**: set the new `JWT_ACCESS_SECRET` and the old one as `JWT_ACCESS_SECRET_PREVIOUS`; tokens signed with the old key work until they expire (at most an hour), then remove it. In production the server refuses to start with a key that looks like a placeholder.

## Authorization

- Permissions are fine-grained keys (`users.update`, `devices.command.privileged`, …) defined once in `packages/shared/src/permissions.ts` and synced to the database on start.
- Roles bundle permissions; users may hold several roles. Five built-in roles are seeded; their permissions can be edited except Super Administrator, which always holds everything.
- **Escalation guard**: an administrator can only grant, revoke or assign permissions they hold themselves, and can only reset passwords or delete users whose roles they could have assigned.
- **Lock-out guard**: a change that would leave no active Super Administrator is rolled back.
- Users cannot disable, delete or change the roles of their own account.

## Audit log

**Tamper evidence.** Every few seconds new entries are sealed into a hash chain: each gets the next
sequence number, the previous entry's hash and `hash = SHA-256(previous hash, entry content)`.
Changing an entry changes its hash; removing one breaks the link of the next. `GET /audit-logs/integrity`
(and the Security page) walks the chain and names the first bad entry. Sealing runs in its own short
transaction under a lock (a PostgreSQL advisory lock), so writers never wait and several API
processes never fork the chain. The newest hash is written to the application log, which should be
shipped off the server: that is what proves the newest entries were not cut off. Retention deletes
only from the start of the chain, so what is kept still verifies. The actor's user id is not hashed
(deleting a user clears it); the actor's email is.

Every sign-in (success and failure), lockout, logout, session revocation, password change and
user/role change is recorded with actor, IP, user agent, request id and a structured diff.
Audit entries are written in the same transaction as the change they describe. The log is
filterable, exportable (CSV with formula-injection protection, or JSON; exports are themselves
audited) and streamed live to authorised admins over Socket.IO.

## Transport and headers

- **HTTPS**: with `FORCE_HTTPS` (default in production) plain-HTTP API calls get 403 `HTTPS_REQUIRED`, page loads are redirected, Socket.IO connections are refused, and responses carry `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Behind a proxy the scheme comes from `X-Forwarded-Proto`, trusted only with `TRUST_PROXY`. `/health` stays open for load balancers, and `/metrics` for a Prometheus reaching the API directly on the private network (a request through the proxy, which always carries `X-Forwarded-For`, still needs HTTPS). In the [Docker deployment](deployment.md#https) Caddy terminates TLS with a Let's Encrypt certificate it renews by itself and redirects HTTP to HTTPS.
- **Headers**: Helmet (strict CSP for the JSON API, frame-ancestors none, no referrer, nosniff), CORS allow-list from `CORS_ORIGINS`, `Cache-Control: no-store`, request ids on every response.
- **Request bodies**: 1 MB JSON limit. Requests that change something must be `application/json` or `multipart/form-data` (415 otherwise), so a page on another site cannot post a form or `text/plain` body at the API.
- **Rate limits**: per caller once known (120 requests a minute per TV, 600 per user or API key), 300 a minute per IP before sign-in, and 600 failed requests a minute per IP across the API (guessing tokens or keys); sign-in per IP (both steps); token refresh; TV enrolment and new TVs asking to be added (and each waiting TV's polling, 60 a minute); password and two-step changes per user. A hotel's TVs and staff usually share one public address, so a plain per-IP limit would throttle the whole hotel.
- **Adding TVs without codes**: anyone can ask to add a TV (`POST /device/pairing`, rate limited per IP, at most 1,000 waiting), but a waiting TV holds only a 256-bit pending secret, stored as a SHA-256 hash, that answers one question: has staff added me yet? It reaches no settings, channels, socket or command. Only a user with `devices.update` adds it, to a hotel they can access; that is audited (`device.claim`). The pairing code on the TV screen is not a secret and is never typed; it lets staff match the TV in front of them to the list, so a fake announcement (for example one reusing a real TV's hardware id) is not added by mistake. A request that is still polling is never replaced by a new one with the same hardware id. Re-adding a known TV rotates its secret, so the old one stops working.
- **Web admin**: the production build carries a Content Security Policy (`script-src 'self'`, `object-src 'none'`, `base-uri 'self'`); `frame-ancestors 'none'` is sent by the web server (Caddy), with HSTS, `nosniff` and `Referrer-Policy: no-referrer`.
- `COOKIE_SECURE=true` and `DATA_ENCRYPTION_KEY` are required in production.

## Encryption at rest

Secrets the platform must read back are encrypted with AES-256-GCM before they are written:
webhook URLs (they often carry an access token) and signing keys, guest Wi-Fi passwords and
authenticator secrets. Each value has a random IV and names the key that sealed it
(`enc1:<key id>:…`), and GCM's tag detects any change. The key is `DATA_ENCRYPTION_KEY` (32 bytes);
without it (development and tests only) a key is derived from the token secret, and the Security
page says so. To rotate, set the new key and move the old one to `DATA_ENCRYPTION_PREVIOUS_KEYS`:
on start, and after a backup restore, every value is re-encrypted with the current key. Values
written before Phase 17 are encrypted on the first start. Backups keep the values encrypted, so a
backup file alone does not reveal them; restoring one needs the key it was made with. Passwords,
refresh tokens, API keys, TV secrets and recovery codes are never stored, only their hashes.

## Alert notifications

- Webhook requests carry `X-HLE-Signature`, an HMAC-SHA256 of the body with a per-channel key, so a
  receiver can reject anything not sent by the platform. Keys can be rotated from the channel.
- Webhook URLs are entered by staff with `monitoring.manage` and are called from the API server, so
  they can reach whatever the server's network can. Redirects are not followed and each call times
  out after 10 seconds. Restricting the reachable addresses is part of security hardening (Phase 17).
- Staff limited to some hotels only see and change channels that are only for their hotels, and
  cannot create channels for every hotel.

## Remote assistance

- Only staff with `remote.assist` can start or watch a session, and only on TVs in their hotels.
  Front desk staff do not have it by default.
- When the TV's room has a checked-in guest, the TV asks the guest first, once per stay: after the
  guest allowed it, later sessions and screenshots on that TV start at once (consent
  `granted_earlier`, with the on-screen notice as usual) until a new guest checks in. A declined
  prompt is not remembered. The TV asks again after the next check-in. The prompt has Decline
  focused, so a stray OK press does not grant access, and it declines on its own after 60 seconds.
- While a session is live the TV shows a notice naming the staff member, over every app when the
  accessibility service is on, otherwise on the hotel's own screens (the only ones staff can see
  then). Sessions end after 60 minutes.
- Frames go from the TV to the people watching through the server and are never written to disk.
  Logs are Hotel Launcher's own process log only; Android does not let an app read others' logs.
- Starting, the guest's answer, log collection and staff ending a session are recorded in the audit log; the session history keeps every session with its end reason and number of keys pressed.
- The accessibility service is off unless the hotel turns it on during provisioning, and does
  nothing outside a session.
- Screenshots ("See the screen now") need `remote.assist` and the TV's hotel. They are refused while
  a guest is checked in, unless that guest allowed remote assistance on the TV during their stay.
  The picture goes to the person who asked and is never stored; each one is recorded in the audit
  log as `assist.screenshot`.
- On TVs where the launcher has adb access (Allow self-updates) and no accessibility service, staff
  in a session the guest allowed can see and drive other apps (keys go through `input keyevent`),
  while the session notice shows only on the hotel's own screens.

## Guest messages

- Front desk staff can send messages (`messages.send`) but not emergency broadcasts, which need
  `messages.emergency`; only those staff can end one. Staff limited to some hotels see and message
  only those hotels.
- A message sent to a guest's room stops showing when that guest checks out, so the next guest never
  sees it, and its history keeps the name it was sent to.
- Message text is shown as plain text on the TV and in the web admin; it is never interpreted as HTML.
- Sending, scheduling, withdrawing and template changes are recorded in the audit log.

## Analytics

- TVs report which channel was watched and for how long, and which app was opened, with the time. The
  server stores the TV, its hotel and room, never the guest's name or stay, and reports only totals
  per hotel, day, hour, channel and app; nothing in the web admin shows what a single room watched.
- Usage is kept for 400 days and then deleted by the hourly maintenance job.
- Uploads are idempotent by event id and limited to 500 events, 30 days old at most and not ending
  in the future, so a TV cannot inflate or backdate figures beyond that window.
- CSV exports need `analytics.export`, neutralise spreadsheet formulas and are recorded in the audit log.

## Administration

- **System settings** need `settings.manage` to change; every change is audited with the old and new values. The audit log cannot be kept for less than 90 days (0 keeps it for ever).
- **API keys** are 256-bit random secrets, stored only as SHA-256 hashes and compared in constant time; only the 8-character id after `hle_` is kept in clear to tell keys apart. A key's power is worked out on every request: the permissions chosen for it, intersected with its creator's current permissions and hotel access, minus a fixed list that keys never hold (key, backup, settings, maintenance, user and role management, remote assistance). Disabling the creator, or revoking or expiring the key, ends access on the next request. Keys are refused on `/auth/*`, so a key cannot mint sessions or change passwords.
- **Backups** contain every account's password hash and every TV secret hash, so they are stored outside the public media folder (`BACKUP_DIR`), downloadable only with `backups.manage`; each download is audited and sent with `Cache-Control: no-store`. Restoring needs `system.maintenance` as well, asks for a typed confirmation in the web admin, takes a safety backup first and runs in one transaction, so a failed restore changes nothing. Sessions are restored with the data: users who did not exist at backup time are signed out.

## Media and signage

- Library files are public under `/media/library/`, like logos and wallpapers, so TVs can fetch them
  without credentials. Their names are 32 hex characters of the content hash and are never listed,
  but anyone holding a link can open it: do not upload anything private.
- Uploads are checked by content, not by name: images are decoded and re-encoded by sharp (which drops
  their metadata, including location), and videos must parse as MP4 or WebM. Image uploads are capped
  at 25 MB and videos at 1 GB; the Caddy front door sets no body limit of its own.
- Staff limited to some hotels see and change only their hotels' schedules, and cannot edit a
  playlist that a hotel outside their access plays.
- TVs check the size and SHA-256 of each file before they play it.
