# REST API v1

Base path: `/api/v1`. JSON in and out. Authenticated endpoints take `Authorization: Bearer <accessToken>`.

## Conventions

**Errors** always have this shape, with a stable machine-readable `code`:

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Request validation failed", "details": [{ "path": "email", "message": "Invalid email address" }], "requestId": "…" } }
```

| Status | Codes |
| --- | --- |
| 400 | `BAD_REQUEST` |
| 401 | `UNAUTHORIZED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_DISABLED`, `ACCOUNT_INACTIVE`, `INVALID_REFRESH_TOKEN`, `REFRESH_RACE`, `INVALID_CODE`, `INVALID_CHALLENGE`, `CHALLENGE_EXPIRED` |
| 403 | `FORBIDDEN`, `PASSWORD_CHANGE_REQUIRED`, `TWO_FACTOR_SETUP_REQUIRED`, `HTTPS_REQUIRED` |
| 404 | `NOT_FOUND`, `ROUTE_NOT_FOUND` |
| 409 | `CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE` |
| 415 | `UNSUPPORTED_MEDIA_TYPE`: requests that change something must send `application/json` (or `multipart/form-data` for uploads) |
| 422 | `VALIDATION_FAILED` |
| 423 | `ACCOUNT_LOCKED` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |

**Lists** accept `page` (1-based), `pageSize` (≤200), `sort`, `order` (`asc`/`desc`), `search` and resource filters, and return:

```json
{ "data": [ … ], "meta": { "page": 1, "pageSize": 25, "total": 120, "totalPages": 5 } }
```

Every response carries `X-Request-Id`.

## Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | none | Liveness: `{ status, uptimeSeconds, startedAt, version, revision }` (`revision` is the commit of a release image, else null) |
| GET | `/health/ready` | none | Readiness with database latency; 503 when the database is down |
| GET | `/metrics` | `Bearer <METRICS_TOKEN>` | Prometheus text format: requests by route pattern and status, response times, TVs by status, live connections, active alerts, background jobs, last backup, release, process memory and CPU. 401 `METRICS_TOKEN_REQUIRED` without the token, and always while `METRICS_TOKEN` is not set. See [deployment](deployment.md#monitoring) |

## Authentication

| Method | Path | Auth | Body / notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | none | `{ email, password }` → `{ accessToken, accessTokenExpiresAt, user }`; sets `hle_rt` (HttpOnly) and `hle_csrf` cookies. With two-step sign-in on, → `{ twoFactorRequired: true, challengeToken, expiresAt }` instead |
| POST | `/auth/login/two-factor` | none | `{ challengeToken, code }` (a 6-digit authenticator code or a recovery code, valid for 5 minutes after the password) → the same session as a plain login. Wrong codes count towards the lockout; each code works once |
| POST | `/auth/refresh` | refresh cookie + `X-CSRF-Token` | Rotates the refresh token, returns a new access token and user |
| POST | `/auth/logout` | refresh cookie + `X-CSRF-Token` | Ends the session, clears cookies. 204 |
| POST | `/auth/logout-all` | bearer | Ends every session of the caller → `{ revoked }` |
| GET | `/auth/me` | bearer | Current user with `roles` and effective `permissions` |
| POST | `/auth/change-password` | bearer | `{ currentPassword, newPassword }`; signs out the caller's other sessions |
| GET | `/auth/sessions` | bearer | `{ data: Session[] }`, `current: true` marks this session |
| DELETE | `/auth/sessions/:id` | bearer | Ends one of the caller's sessions. 204 |
| GET | `/auth/two-factor` | bearer | `{ enabled, enabledAt, recoveryCodesLeft, required }` |
| POST | `/auth/two-factor/setup` | bearer | `{ password }` → `{ secret, otpauthUrl }` for the authenticator app |
| POST | `/auth/two-factor/enable` | bearer | `{ code }`, the first code from the app → `{ recoveryCodes }` (10, shown once) |
| POST | `/auth/two-factor/disable` | bearer | `{ password }`. 403 while System settings require it. 204 |
| POST | `/auth/two-factor/recovery-codes` | bearer | `{ password }` → ten new `{ recoveryCodes }`; the old ones stop working |

The `/auth/*` endpoints stay available while a user must change their password (`PASSWORD_CHANGE_REQUIRED`) or, when System settings require it, set up two-step sign-in (`TWO_FACTOR_SETUP_REQUIRED`); everything else answers 403 until they do. API keys are not held back by the two-step rule.

## Users

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/users` | `users.read` | Filters: `search` (name/email), `status` (`active`/`locked`/`disabled`), `roleId`. Sort: `fullName`, `email`, `status`, `createdAt`, `lastLoginAt` |
| POST | `/users` | `users.create` | `{ email, fullName, password, roleIds[], mustChangePassword? }` (default `true`) |
| GET | `/users/:id` | `users.read` | |
| PATCH | `/users/:id` | `users.update` | Any of `{ email, fullName, status: active|disabled, roleIds }` |
| DELETE | `/users/:id` | `users.delete` | 204. Audit history is kept |
| POST | `/users/:id/reset-password` | `users.update` | `{ password, mustChangePassword? }`; revokes sessions, clears lockout. 204 |
| POST | `/users/:id/two-factor/reset` | `users.update` | Turns off another user's two-step sign-in (lost phone) and ends their sessions; same rules as a password reset → `User` |
| POST | `/users/:id/unlock` | `users.update` | Clears a lockout |
| POST | `/users/:id/revoke-sessions` | `users.update` | → `{ revoked }` |

Rules: no self-disable, self-delete or self-role-change; you can only assign roles whose permissions you hold; at least one active Super Administrator must remain.

## Roles and permissions

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/roles` | `roles.read` | `{ data: Role[] }` with `permissions` and `userCount` |
| POST | `/roles` | `roles.create` | `{ key, name, description?, permissions[] }`. `key`: `^[a-z][a-z0-9_]{1,63}$` |
| GET | `/roles/:id` | `roles.read` | |
| PATCH | `/roles/:id` | `roles.update` | Any of `{ name, description, permissions }`. Super Administrator permissions are fixed |
| DELETE | `/roles/:id` | `roles.delete` | Built-in roles and roles still assigned to users cannot be deleted |
| GET | `/permissions` | `roles.read` | Full catalog `{ key, group, groupLabel, description }` |

## Audit log

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/audit-logs` | `audit.read` | Filters: `search`, `action`, `outcome`, `actorId`, `entityType`, `entityId`, `from`, `to` (ISO 8601). Sort: `occurredAt` (default, desc), `action`, `actorEmail`, `outcome` |
| GET | `/audit-logs/actions` | `audit.read` | Distinct action names for filter pickers |
| GET | `/audit-logs/integrity` | `audit.read` | Seals new entries, then checks the whole hash chain → `AuditIntegrity`: `sealed`, `pending`, `ok`, `brokenAt` (`seq`, `id`, `occurredAt`, `reason`: `changed` or `missing_before`), `head` |
| GET | `/audit-logs/export` | `audit.read` + `audit.export` | Same filters plus `format=csv|json`; streamed download (max 100,000 rows) |

Recorded actions in Phase 1: `auth.login`, `auth.logout`, `auth.logout_all`, `auth.account_locked`, `auth.refresh_token_reuse`, `auth.password_change`, `auth.session_revoke`, `user.create`, `user.update`, `user.delete`, `user.password_reset`, `user.unlock`, `user.sessions_revoke`, `role.create`, `role.update`, `role.delete`, `audit.export`.

## Hotels and rooms

Users see only the hotels they are assigned to (`allHotels` or `hotelIds` on the user). Resources in
other hotels answer 404.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/hotels` | `hotels.read` | Filters: `search` (name, code, city), `status`. Sort: `name`, `code`, `city`, `createdAt`. Rows include `roomCount`, `deviceCount`, `onlineCount` |
| POST | `/hotels` | `hotels.create` | All-hotel users only. Body: `code`, `name`, `timezone` (IANA) required; `addressLine`, `city`, `country` (ISO 3166 alpha-2), `phone`, `email`, `defaultLanguage`, `status`, `notes` |
| GET/PATCH/DELETE | `/hotels/:hotelId` | `hotels.read` / `hotels.update` / `hotels.delete` | Delete is refused while the hotel has TVs. PATCH also takes the guest settings: `guestLanguages` (the default language is always included), `welcomeMessages` (`{ "<lang>": text ≤ 500 }`, only for offered languages), `checkInTime` / `checkOutTime` (HH:MM), `wifiSsid` (≤ 32 bytes), `wifiPassword` (≤ 63), `accentColor` (#RRGGBB). Saving tells the hotel's TVs to reload |
| POST | `/hotels/:hotelId/logo` | `hotels.update` | Multipart field `logo`: PNG, JPEG or WebP up to 5 MB. Re-encoded as PNG fitting 1200 × 600; returns the hotel with `logoUrl` |
| DELETE | `/hotels/:hotelId/logo` | `hotels.update` | |
| GET | `/hotels/:hotelId/rooms` | `rooms.read` | Filters: `search`, `status` (`available`, `maintenance`, `out_of_order`), `occupied`, `floor`. Sort: `number`, `floor`, `roomType`, `status`. Rows include `deviceCount`, `onlineDeviceCount` and `currentStay` (the checked-in guest, or null) |
| POST | `/hotels/:hotelId/rooms` | `rooms.create` | Body: `number` required; `floor`, `roomType`, `status`, `occupied`, `notes`. Numbers are unique per hotel |
| POST | `/hotels/:hotelId/rooms/import` | `rooms.create` + `rooms.update` | Multipart field `file` (CSV, ≤ 2 MB, ≤ 5,000 rows; comma or semicolon). Fields `mode` (`upsert` default, or `create`) and `dryRun` (`true`/`false`). Columns: `number` (required), `floor`, `room_type`, `status`, `occupied`, `notes`; blank cells keep current values; a room with a checked-in guest cannot be imported as vacant. Returns `{ dryRun, applied, rows, created, updated, unchanged, errors: [{ line, message }] }`, status 422 when there are errors, in which case nothing is written |
| GET | `/hotels/:hotelId/rooms/export` | `rooms.read` | CSV in the import format |
| GET/PATCH/DELETE | `/hotels/:hotelId/rooms/:roomId` | `rooms.read` / `rooms.update` / `rooms.delete` | TVs in a deleted room stay enrolled, unassigned. PATCH `occupied: false` answers 409 while a guest is checked in |
| POST | `/hotels/:hotelId/rooms/bulk-status` | `rooms.update` | Body: `roomIds` (1–500, all in this hotel, else 422), `status`. Returns `{ updated }`; audited once as `room.bulk_status` |
| POST | `/hotels/:hotelId/rooms/:roomId/check-in` | `rooms.update` | Body: `guestName` (≤ 120) required; `language` (one the hotel offers, or null for the hotel default), `departureDate` (YYYY-MM-DD, not before today in the hotel's time zone), `notes`. Arrival is today in the hotel's time zone. Marks the room occupied and tells its TVs to reload. 409 if a guest is already checked in or the room is out of order |
| POST | `/hotels/:hotelId/rooms/:roomId/check-out` | `rooms.update` | Closes the open stay and marks the room vacant; 409 if nobody is checked in |
| GET | `/hotels/:hotelId/rooms/:roomId/stays` | `rooms.read` | Paginated stay history, newest first, with who checked each guest in and out |
| GET | `/hotels/:hotelId/enrollment-codes` | `devices.update` | Codes are never returned after creation |
| POST | `/hotels/:hotelId/enrollment-codes` | `devices.update` | Body: `label`, `maxUses` (1–10,000, default 50), `expiresInHours` (1–2,160, default 72). The response contains `code` once |
| DELETE | `/hotels/:hotelId/enrollment-codes/:tokenId` | `devices.update` | Revokes the code |

## TVs

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/devices/register` | public, rate limited | Body: `enrollmentCode`, `hardwareId` (8–128 chars, stable per TV); optional `serial`, `macAddress`, `manufacturer`, `model`, `androidVersion`, `sdkInt`, `launcherVersion`, `launcherVersionCode`. Returns `{ deviceId, deviceSecret, hotelId, hotelName }`. Enrolling the same `hardwareId` again keeps the TV and rotates its secret |
| POST | `/device/pairing` | public, rate limited | A new TV announces itself, with no code. Body: `hardwareId` and the optional facts of `/devices/register`, plus `ipAddress` (the TV's own network address; the request's address otherwise). Returns `{ pendingId, pendingSecret, pairingCode }`. The TV gets no access until staff add it; `pairingCode` (like `K7Q-2MX`) is only shown on the TV so staff can tell TVs apart. An earlier announcement of the same `hardwareId` that stopped polling is replaced. At most 1,000 TVs wait at once (429 beyond) |
| GET | `/device/pairing` | `Authorization: Pending <pendingId>:<pendingSecret>`, limited per TV | The waiting TV polls: `{ status: 'pending', pairingCode }` or `{ status: 'claimed', deviceId, hotelId, hotelName }`. Once claimed, the TV authenticates as `Device <deviceId>:<pendingSecret>`. 401 `PAIRING_UNKNOWN` when dismissed or expired: announce again |
| GET | `/pending-devices` | `devices.update` | TVs waiting to be added, last seen first (up to 500): `id`, `pairingCode`, `hardwareId`, `serial`, `macAddress`, `manufacturer`, `model`, `androidVersion`, `launcherVersion`, `ipAddress`, `online` (polled in the last minute), `sameNetwork` (the TV reaches the server from the same internet address as this request, so it is on the viewer's network), `firstSeenAt`, `lastSeenAt`, and `knownDevice` (`{ id, name, hotelName, roomNumber }` when this TV was added before). Waiting TVs not seen for 7 days are removed |
| POST | `/pending-devices/:id/claim` | `devices.update` | Body: `hotelId` (one the user can access), optional `roomId` (a room of that hotel) and `name` (default "Room <number>", else make and model). Creates the TV, or for a `knownDevice` moves it and keeps its history and tags while its old credentials stop working. Returns the `Device`; audited as `device.claim`. 409 when someone else added or dismissed it first |
| DELETE | `/pending-devices/:id` | `devices.update` | Removes a waiting TV from the list; audited as `device.pending_dismiss`. If it is still running it announces itself again |
| GET | `/devices` | `devices.read` | Filters: `search` (name, serial, hardware id, MAC, IP, model, room), `status` (`online`, `warning`, `offline`), `hotelId`, `roomId`, `unassigned=true`, `tag`, and exact `manufacturer`, `model`, `launcherVersion`, `androidVersion`. Sort: `name`, `status`, `lastSeenAt`, `model`, `hotel`, `room`, `launcherVersion`. Each TV includes `tags` |
| GET | `/devices/facets` | `devices.read` | Optional `hotelId`. Distinct `manufacturers`, `models`, `launcherVersions`, `androidVersions` and `tags`, each `[{ value, count }]`, across the TVs the user can see |
| GET | `/devices/export` | `devices.read` | Same filters as the list. CSV of up to 20,000 TVs: name, hotel, room, status, last seen, hardware, versions, network, tags |
| POST | `/devices/bulk-tags` | `devices.update` | Body: `deviceIds` (1–1,000, all visible to the user, else 422), `add` and/or `remove` (tags). A TV holds at most 20 tags. Returns `{ updated }`; audited once as `device.bulk_tags` |
| GET | `/devices/:id` | `devices.read` | Includes the latest `metrics` and `tags` |
| GET | `/devices/:id/history` | `devices.read` | `hours` 1–336 (default 24). Returns `{ from, to, samples, events, availabilityPercent }`: health readings kept every 5 minutes (CPU, memory and storage used %, temperature, Wi-Fi RSSI), connection events newest first (`registered`, `re_enrolled`, `online`, `offline`, `replaced`), and the share of the window the TV was connected. Readings are kept 14 days and events 90 days |
| PUT | `/devices/:id/tags` | `devices.update` | Body: `tags`, up to 20; lower-case letters, digits and dashes, up to 40 characters (input is lower-cased) |
| POST | `/devices/:id/replace` | `devices.update` + `devices.delete` | Body: `replacementId`, another TV enrolled to the same hotel. The replacement takes this TV's name, room and tags; this TV is removed and its credentials stop working. Returns the replacement |
| PATCH | `/devices/:id` | `devices.update` | Body: `name`, `roomId` (a room of the TV's hotel, or `null`) |
| DELETE | `/devices/:id` | `devices.delete` | Disconnects the TV; it must enroll again |

### For TVs

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/device/config` | `Authorization: Device <deviceId>:<secret>` | `DeviceConfig`: the TV's name, its hotel's guest settings (languages, welcome messages, times, Wi-Fi, logo, colour), its room, `guest` (`{ name, language, departureDate, stayId }` of the checked-in guest, or null), `welcome`: the hotel's welcome screen (`DeviceWelcome`, see [Welcome screen](#welcome-screen)) or null while it is off, and `branding`: the live theme settings with `themeId`, `version`, the resolved `accentColor` and `wallpaperUrls` (the built-in look when the hotel has no published theme), `iptv`: `{ lineupId, version, channelCount, guideUpdatedAt }` of the hotel's channel lineup, or null, and `apps`: the hotel's apps in home-screen order (`appId`, `packageName`, `label`, `iconUrl`, `showOnHome`, and `release` with `id`, `versionCode`, `versionName`, `sha256`, `sizeBytes`, `downloadPath`, or null to only show the app where it is installed), and `ota`: the launcher update a running campaign offers this TV (`campaignId`, `build` with `id`, `versionCode`, `versionName`, `sha256`, `sizeBytes`, `downloadPath`, and the hotel-local `windowStart`/`windowEnd`, equal for any time, and `immediate`: true when picked for this TV with "Install now", so it installs at once even while in use and asks on the TV when it cannot install silently), or null, and `media`: the signage and screensaver schedules that reach the TV and have not ended (`id`, `placement`, `startDate`, `endDate`, `daysOfWeek`, `startTime`, `endTime`, `idleMinutes`, `priority`, and `items` with `assetId`, `kind`, `url`, `sha256`, `sizeBytes`, `durationSeconds`), in the hotel's time zone, and `messages`: the messages showing on the TV now, newest first, in its guest's language with `{guest}` and `{room}` filled in (`id`, `kind`, `title`, `body`, `sentAt`, `expiresAt`, `read`); fetching marks them delivered |
| GET | `/device/channels` | Device | `DeviceChannelList`: `lineupId`, `version` and the lineup's enabled channels in number order (`id`, `number`, `name`, `streamUrl`, `logoUrl`, `category`, `language`). Fetch again when `iptv.version` changes |
| GET | `/device/epg?hours=24` | Device | `Guide` from an hour ago for `hours` (1–48) more: `programmes` with `channelId`, `title`, `description`, `category`, `start`, `end`. Fetch again when `iptv.guideUpdatedAt` changes |

These three answer with an `ETag` and `Cache-Control: private, no-cache`. Send it back as
`If-None-Match` and an unchanged answer is `304` with no body (`generatedAt` in the settings, and
the guide's `from`/`to`, do not count as changes). Each TV may make 120 requests a minute.
| GET | `/device/apps/releases/:releaseId/apk` | Device | The APK of a release the TV's hotel rolls out (404 for any other), with `X-Checksum-Sha256` |
| POST | `/device/apps/report` | Device | Body: `apps`, up to 500 of `{ packageName, versionCode, versionName, state, error }` (`state`: `installed`, `pending`, `downloading`, `installing`, `failed`, `needs_device_owner`, `not_installed`; missing versions mean not installed). Answers 204 |
| GET | `/device/ota/builds/:buildId/apk` | Device | The launcher build a campaign offers this TV (404 otherwise), with `X-Checksum-Sha256` |
| POST | `/device/lan/report` | Device | Body: `scan` (`{ ownIp, ips }`) or `install` (`{ ip, state, message? }`); private IPv4 addresses only. Answers 204 |
| POST | `/device/ota/report` | Device | Body: `campaignId`, `state` (`waiting`, `downloading`, `installing`, `updated`, `failed`, `needs_device_owner`), optional `error` (for `waiting`: why the TV has not started yet). 404 for a campaign that does not include the TV's hotel. Answers 204 |
| POST | `/device/messages/:id/read` | Device | The guest opened the message, or acknowledged an emergency broadcast. 404 when it was not sent to this TV. Answers 204 |
| GET | `/device/weather` | Device | `WeatherReport` for the hotel's welcome screen: `temperature`, `high`, `low` (rounded, in `unit`), `unit` (`celsius` or `fahrenheit`), `condition` (`clear`, `partly_cloudy`, `cloudy`, `fog`, `drizzle`, `rain`, `snow`, `showers`, `thunderstorm`), `isDay`, `observedAt`. 204 when the hotel shows no weather, 503 `WEATHER_UNAVAILABLE` when Open-Meteo cannot be reached and no report from the last 6 hours is kept. The server asks Open-Meteo at most every 30 minutes per place |
| POST | `/device/reception-call` | Device | The guest pressed "Call reception": raises a `guest_call_request` alert (warning, even in a maintenance window) for staff to call the room back, with its notifications. Answers `{ status: requested }`, or `{ status: pending }` while the TV's earlier request is still open. 409 when the hotel's welcome screen has no call button |
| POST | `/device/usage` | Device | `{ events: UsageEventInput[] }`, up to 500: `{ id, kind: channel or app, subject (channel id or package), label, startedAt, seconds }`. Answers `{ accepted, duplicates, ignored }`; ids already received count as duplicates, events older than 30 days or ending in the future are ignored |

Media files are served at `/media/...` (outside `/api/v1`), public and cached as immutable, with
range requests for video; logo, wallpaper and library file names change with their content.

## Branding

Themes are shared by all hotels. Each has a draft and numbered published versions; a hotel uses the
live version of its theme (`Hotel.themeId`, `themeName`), or the built-in look when it has none.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/themes` | `branding.read` | All themes with `draft`, `published` (or null), `publishedVersion`, `hasUnpublishedChanges`, `mediaPath` and the hotels using them (only hotels the user can access) |
| POST | `/themes` | `branding.manage` | Body: `name` (unique, case-insensitive), `description`, optional `copyFromId` to start from another theme's draft and wallpapers |
| GET | `/themes/:id` | `branding.read` | |
| PATCH | `/themes/:id` | `branding.manage` | Body: `name`, `description`, `draft` (any subset of the settings below). `draft.wallpapers` may only reorder or drop files; upload to add |
| DELETE | `/themes/:id` | `branding.manage` | 409 while hotels use it. Deletes versions and wallpapers |
| POST | `/themes/:id/wallpapers` | `branding.manage` | Multipart field `wallpaper`: PNG, JPEG or WebP up to 15 MB. Cropped to fill 1920×1080 and stored as JPEG under `mediaPath`; up to 10 per theme (409 beyond) |
| POST | `/themes/:id/discard` | `branding.manage` | Resets the draft to the live version |
| POST | `/themes/:id/publish` | `branding.publish` | Body: optional `note`. Stores the draft as the next version and tells the TVs of every hotel using the theme to reload. 409 when nothing changed |
| GET | `/themes/:id/versions` | `branding.read` | Newest first: `version`, `settings`, `note`, `publishedBy`, `publishedAt`, `restoredFrom` |
| POST | `/themes/:id/versions/:version/restore` | `branding.publish` | Publishes an earlier version again as a new version (roll back) and makes it the draft |
| PUT | `/themes/:id/hotels` | `branding.publish` | Body: `hotelIds`. Sets which of the user's hotels use the theme; their TVs reload. The theme must be published |

Settings (`ThemeSettings`): `backgroundColor`, `textColor` (`#RRGGBB`), `accentColor` (`#RRGGBB`, or
null for each hotel's own), `overlayPercent` (0–80, darkening over the wallpaper), `font` (`sans`,
`light`, `condensed`, `serif`), `layout` (`left`, `center`, `photo_tiles` for large photo cards in the guest menu, or `full_photo` for a full-screen photo with the menu as a list of names on the left), `clockFormat` (`24h`, `12h`),
`showClock`, `showRoomNumber`, `showWifi`, `showCheckout`, `wallpapers` (file names) and
`slideshowSeconds` (0 for a still wallpaper, else 5–3,600).

Staff limited to some hotels see only their hotels on a theme, and cannot change a theme that hotels
outside their access use. Recorded actions: `theme.create`, `theme.update`, `theme.wallpaper_add`,
`theme.publish`, `theme.rollback`, `theme.discard`, `theme.assign`, `theme.delete`.

## IPTV

A channel lineup is a list of live TV channels with a programme guide, shared by hotels; a hotel uses
one (`Hotel.lineupId`, `lineupName`). Every change to a lineup's channels bumps its `version` and
tells the TVs of the hotels using it to reload.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/iptv/lineups` | `iptv.read` | All lineups with `version`, `channelCount`, `enabledCount`, `epg` (`importedAt`, `sourceName`, `programmes`, `channelsWithGuide`, `from`, `to`, or null) and the hotels using them (only hotels the user can access) |
| POST | `/iptv/lineups` | `iptv.manage` | Body: `name` (unique, case-insensitive), `description`, optional `copyFromId` to start with a copy of another lineup's channels |
| GET | `/iptv/lineups/:id` | `iptv.read` | |
| PATCH | `/iptv/lineups/:id` | `iptv.manage` | Body: `name`, `description` |
| DELETE | `/iptv/lineups/:id` | `iptv.manage` | 409 while hotels use it. Deletes its channels and guide |
| PUT | `/iptv/lineups/:id/hotels` | `iptv.manage` | Body: `hotelIds`. Sets which of the user's hotels use the lineup; their TVs reload |
| GET | `/iptv/lineups/:id/channels?search=` | `iptv.read` | Channels in number order; `search` matches name, category and guide id |
| POST | `/iptv/lineups/:id/channels` | `iptv.manage` | Body: `number` (1–9,999, unique in the lineup, else 409), `name`, `streamUrl` (`http(s)`, `udp`, `rtp`, `rtsp` or `rtmp`), optional `logoUrl` (http(s)), `category`, `language` (two letters), `epgId`, `enabled` |
| PATCH | `/iptv/lineups/:id/channels/:channelId` | `iptv.manage` | Any of the fields above |
| POST | `/iptv/lineups/:id/channels/bulk` | `iptv.manage` | Body: `action` (`enable`, `disable`, `delete`), `ids`. Returns `{ affected }` |
| POST | `/iptv/lineups/:id/import/m3u` | `iptv.manage` | Multipart field `playlist` (extended M3U, up to 5 MB) and fields `mode` (`merge` keeps channels the playlist does not list, `replace` removes them) and `dryRun` (`true` to only report). Reads `tvg-chno`, `tvg-id`, `tvg-logo`, `tvg-language`, `group-title`/`#EXTGRP`. Existing channels are matched by stream address, then guide id, then name, and updated in place. Missing or taken numbers get the next free ones. Returns `M3uImportResult` with skipped lines in `errors` |
| GET | `/iptv/lineups/:id/export.m3u` | `iptv.read` | The lineup as an extended M3U playlist |
| POST | `/iptv/lineups/:id/import/epg` | `iptv.manage` | Multipart field `guide`: XMLTV, plain or gzipped, up to 100 MB. Keeps programmes of the lineup's guide ids from a day ago to 14 days ahead and replaces the stored guide; a file with nothing usable is refused (422) and the old guide kept. Returns `EpgImportResult` with `unmatchedEpgIds` |
| GET | `/iptv/lineups/:id/guide?from=&hours=6` | `iptv.read` | `Guide` for every channel of the lineup from `from` (default now) for `hours` (1–48) |

Programmes that ended more than a day ago are purged hourly. Staff limited to some hotels cannot change
a lineup that hotels outside their access use. Recorded actions: `iptv.lineup_create`,
`iptv.lineup_update`, `iptv.lineup_delete`, `iptv.assign`, `iptv.channel_create`,
`iptv.channel_update`, `iptv.channel_enable`, `iptv.channel_disable`, `iptv.channel_delete`,
`iptv.m3u_import`, `iptv.epg_import`.

## Apps

An app is an Android package in the catalog, with uploaded releases (APKs) or none when it comes
preinstalled on the TVs. Each hotel that uses an app has a release its TVs install (or none, to only
show it where installed) and a home-screen switch and position. TVs report what they have installed.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/apps` | `apps.read` | `ManagedApp` list: `packageName`, `label`, `description`, `category`, `iconUrl`, `releases` (newest first: `versionCode`, `versionName`, `minSdk`, `targetSdk`, `sizeBytes`, `sha256`, `notes`, `uploadedBy`, `uploadedAt`), `hotels` (`hotelId`, `hotelName`, `releaseId`, `versionCode`, `showOnHome`; only hotels the user can access) and `installs` (`devices`, `upToDate`, `pending`, `failed`) |
| POST | `/apps` | `apps.manage` | Adds a preinstalled app. Body: `packageName`, `label`, optional `description`, `category` (`streaming`, `music`, `news`, `kids`, `games`, `hotel`, `utilities`, `other`). 409 if the package is in the catalog |
| POST | `/apps/upload` | `apps.manage` | Multipart field `apk` (up to 300 MB) and optional `notes`. Package, version, SDK levels and label are read from the APK's binary manifest. A new package creates the app; a known one gets a release (409 if that `versionCode` exists). Returns `{ app, release, createdApp }`; 422 when the file is not an APK |
| GET | `/apps/:id` | `apps.read` | |
| PATCH | `/apps/:id` | `apps.manage` | Body: `label`, `description`, `category` |
| DELETE | `/apps/:id` | `apps.manage` | 409 while hotels use it. Deletes its APKs and icon |
| POST | `/apps/:id/icon` | `apps.manage` | Multipart field `icon`: PNG, JPEG or WebP up to 5 MB, stored as a 256 × 256 PNG |
| DELETE | `/apps/:id/releases/:releaseId` | `apps.manage` | 409 while a hotel installs that release |
| PUT | `/apps/:id/hotels` | `apps.manage` | Body: `hotels`, each `{ hotelId, releaseId, showOnHome }`. Sets the user's hotels using the app; hotels left out stop showing it (TVs keep it installed). Choosing an older release rolls the TVs back |
| GET | `/apps/:id/installs?hotelId=` | `apps.read` | One row per TV of the hotels using the app: installed `versionCode`/`versionName`, `targetVersionCode`, `state`, `error`, `reportedAt`, `online` |
| GET | `/hotels/:hotelId/apps` | `apps.read` | The hotel's apps as its TVs get them, in home-screen order |
| PUT | `/hotels/:hotelId/apps/order` | `apps.manage` | Body: `appIds`, each of the hotel's apps once |

A TV's state is `installed` when it has the hotel's release (or any version, for apps without one),
`pending` until it reports progress, then what it reports. APKs are stored under `APP_STORAGE_DIR`
by checksum and served only to TVs of hotels that roll the release out. Staff limited to some
hotels cannot change an app that hotels outside their access use. Recorded actions: `app.create`,
`app.release_upload`, `app.update`, `app.icon_update`, `app.delete`, `app.release_delete`,
`app.rollout`, `app.reorder`.

## Launcher updates (OTA)

A launcher build is an APK of the launcher package (`LAUNCHER_PACKAGE`, default `com.hle.launcher`).
A campaign offers one build to the TVs of some hotels, optionally only those with given tags, to a
share of them (`rolloutPercent`) and only inside a hotel-local time window. Each TV falls in a fixed
bucket (SHA-256 of campaign and TV id), so widening the rollout only adds TVs. A TV counts as
updated once it runs that version code or newer, whatever it reported.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/ota/builds` | `ota.read` | `LauncherBuild` list, newest first: `versionCode`, `versionName`, `minSdk`, `targetSdk`, `sizeBytes`, `sha256`, `notes`, `uploadedBy`, `uploadedAt`, `deviceCount` (TVs running it), `campaignCount` |
| POST | `/ota/builds/upload` | `ota.manage` | Multipart field `apk` and optional `notes`. 422 when the APK is not the launcher package, 409 if the version code exists |
| PATCH | `/ota/builds/:id` | `ota.manage` | Body: `notes` |
| DELETE | `/ota/builds/:id` | `ota.manage` | 409 while a campaign uses it |
| GET | `/ota/campaigns` | `ota.read` | `OtaCampaign` list: `name`, `buildId`, `buildVersionCode`, `buildVersionName`, `status` (`draft`, `running`, `paused`, `completed`, `cancelled`), `hotels`, `tags`, `rolloutPercent`, `windowStart`, `windowEnd`, `pauseAfterFailures`, `progress` (`targeted`, `updated`, `inProgress`, `failed`, `waiting`, `notYetReached`), timestamps. Only hotels the user can access are listed and counted |
| POST | `/ota/campaigns` | `ota.manage` | Creates a draft. Body: `name`, `buildId`, `hotelIds` (all accessible to the user, else 422), `tags`, `rolloutPercent` 1–100, `windowStart`, `windowEnd` (`HH:MM`; may cross midnight), `pauseAfterFailures` (0 never pauses) |
| GET | `/ota/campaigns/:id` | `ota.read` | |
| PUT | `/ota/campaigns/:id` | `ota.manage` | Same body. While running only the name, window, failure limit and a wider rollout may change (409 otherwise) |
| POST | `/ota/campaigns/:id/actions` | `ota.manage` | Body: `action`: `start` (draft), `pause` (running), `resume` (paused), `cancel` (draft, running or paused). 409 from any other status |
| DELETE | `/ota/campaigns/:id` | `ota.manage` | 409 while running or paused |
| POST | `/ota/devices/:id/install` | `ota.manage` | `{ buildId }`. Installs that build on this one TV now: creates a running campaign that reaches only this TV, at any time of day (`device: { id, name }` on the campaign), and cancels the TV's earlier unfinished one-TV campaigns. The TV is told at once if online (its config `ota.immediate` is `true`, and a `go_home` command brings up the home screen so older launchers start too), otherwise when it connects. 409 when the TV already runs that version or newer, or has no hotel; 404 for a TV outside the user's hotels |
| GET | `/ota/campaigns/:id/devices?state=` | `ota.read` | One row per TV the campaign reaches (within the user's hotels): `deviceId`, `deviceName`, `hotelId`, `hotelName`, `roomNumber`, `online`, `launcherVersion`, `launcherVersionCode`, `state` (`waiting`, or the TV states above), `error`, `updatedAt`. Optional `state` filter |

A running campaign pauses itself when as many TVs as `pauseAfterFailures` failed, and completes when
it is at 100% and every targeted TV is updated, whether a TV reports it or its next heartbeat carries
the new version code. Staff limited to some hotels see only those, and cannot change a campaign that
includes other hotels. Recorded actions: `ota.build_upload`, `ota.build_update`, `ota.build_delete`,
`ota.campaign_create`, `ota.campaign_update`, `ota.campaign_start`, `ota.campaign_pause`,
`ota.campaign_resume`, `ota.campaign_cancel`, `ota.campaign_delete`, `ota.campaign_complete`.

## Remote commands

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/commands` | `devices.command` (+ `devices.command.privileged` for `clear_app_data`) | Body: `type`, `payload`, `target`, optional `ttlMinutes` (1–1,440, default 15). `target` is `{ deviceIds }` or `{ hotelId, tag?, onlineOnly? }`; up to 5,000 TVs, 422 when none match. Returns the `CommandBatch`; audited as `device.command` |
| GET | `/commands` | `devices.read` | Batches newest first, optional `hotelId`. Each has `type`, `payload`, `targetLabel`, `total` and `counts` per status |
| GET | `/commands/:id` | `devices.read` | One batch |
| GET | `/commands/:id/devices` | `devices.read` | Per-TV commands, optional `status`. Each has the TV's `status`, its answer `message` and times |
| POST | `/commands/:id/cancel` | `devices.command` | Cancels the TVs that have not received it yet; audited as `device.command_cancel` |
| GET | `/devices/:id/commands` | `devices.read` | Commands sent to one TV, newest first |
| GET | `/devices/:id/lan` | `devices.read` | The TV's last `lan_scan` (`scannedAt`, `ownIp`, `tvs` matched to added and waiting TVs) and the `installs` it runs, with `state` (`connecting`, `waiting_allow`, `installing`, `finishing`, `done`, `failed`) and `message`. Kept in memory |

Command types and payloads: `reload_config`, `go_home`, `set_volume` (`{ level: 0–100 }`), `mute`,
`unmute`, `launch_app` (`{ packageName }`), `screen_off`, `screen_on`, `reboot`, `clear_app_data`
(`{ packageName }`), `allow_self_updates` (the TV asks once to allow the launcher's adb key; see
`docs/tv-provisioning.md`), `lan_scan` and `lan_install` (`{ ip }`, a 192.168/10/172.16-31 address: the TV
installs Hotel Launcher on another TV of its network over adb; progress in `GET /devices/:id/lan`). Statuses: `queued` (waiting for the TV to connect), `sent`, `succeeded`,
`failed`, `expired` (the TV did not connect within `ttlMinutes`), `cancelled`. Batches are kept 90
days. Which commands a TV can carry out depends on how it is provisioned, see
[TV provisioning](tv-provisioning.md).

## Dashboard and alerts

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/dashboard/summary` | `dashboard.read` | Counts for hotels, rooms, TVs by status, open alerts |
| GET | `/dashboard/trends?hours=24` | `dashboard.read` | Online / warning / offline counts every 5 minutes (1–720 hours) |
| GET | `/dashboard/breakdowns` | `dashboard.read` | TVs by brand, launcher version and Android version |
| GET | `/dashboard/system` | `dashboard.read` + `monitoring.read` | API, database and realtime health |
| GET | `/alerts` | `monitoring.read` | Filters: `status` (`open`, `acknowledged`, `resolved`, `active`), `severity`, `hotelId`, `deviceId` |
| POST | `/alerts/:id/acknowledge`, `/alerts/:id/resolve` | `monitoring.manage` | |

Alerts are raised and cleared automatically by the rules under [Monitoring](#monitoring). An alert
has a TV (`deviceId`) or, for a hotel outage, only a hotel.

Recorded actions in Phase 2 add `hotel.*`, `room.*`, `enrollment_token.create`, `enrollment_token.revoke`,
`device.register` (failures recorded with outcome `failure`), `hotel.logo_update`, `hotel.logo_remove`, `room.import`, `device.update`, `device.delete`, `alert.acknowledge`,
`alert.resolve`.

## Monitoring

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/monitoring/overview?days=14&hotelId=` | `monitoring.read` | `MonitoringOverview`: per hotel `total`, `online`, `warning`, `offline` TVs, `activeAlerts`, `criticalAlerts` and `maintenanceUntil`; `trend` of alerts raised per UTC day by severity (`days` 1–90); `byType` with `active`, `raised` and `medianMinutesToResolve`; the five `noisiestDevices` |
| GET | `/monitoring/rules` | `monitoring.read` | `{ defaults, hotels }`: the rule set, and the hotels (within the user's access) that override some rules |
| PUT | `/monitoring/rules/defaults` | `monitoring.manage`, every hotel | Body: every rule type, each `{ enabled, severity, threshold }`. 403 for staff limited to some hotels |
| PUT | `/monitoring/rules/hotels/:hotelId` | `monitoring.manage` | Body: the rules this hotel sets differently; `{}` returns it to the defaults |
| GET | `/monitoring/maintenance?hotelId=` | `monitoring.read` | Windows that end in the future or ended in the last 7 days, with `active` |
| POST | `/monitoring/maintenance` | `monitoring.manage` | Body: `hotelId`, `startsAt`, `endsAt` (ISO 8601 with offset; at most 14 days, ending in the future), `reason` |
| DELETE | `/monitoring/maintenance/:id` | `monitoring.manage` | Deletes a planned window or ends a running one now; 409 once it has ended |
| GET | `/monitoring/notifications/settings` | `monitoring.read` | `{ emailConfigured }` (the server has `SMTP_URL`) |
| GET | `/monitoring/notifications/channels` | `monitoring.read` | Channels: `name`, `kind` (`webhook`, `email`), `url`, `secret`, `emails`, `minSeverity`, `hotels` (empty for every hotel), `notifyResolved`, `enabled`, `lastDelivery` |
| POST | `/monitoring/notifications/channels` | `monitoring.manage` | Body: `name`, `kind`, `url` (webhook, http or https), `emails` (email, 1–20), `minSeverity`, `hotelIds`, `notifyResolved`, `enabled`. A webhook gets a new signing `secret`. 422 for email when SMTP is not set up, and for an empty `hotelIds` from staff limited to some hotels |
| PUT | `/monitoring/notifications/channels/:id` | `monitoring.manage` | Same body; the kind cannot change |
| DELETE | `/monitoring/notifications/channels/:id` | `monitoring.manage` | |
| POST | `/monitoring/notifications/channels/:id/test` | `monitoring.manage` | Sends a test message once and returns the delivery |
| POST | `/monitoring/notifications/channels/:id/rotate-secret` | `monitoring.manage` | New webhook signing key |
| GET | `/monitoring/notifications/deliveries?channelId=&limit=100` | `monitoring.read` | Newest first (up to 500): `event` (`raised`, `resolved`, `test`), `status` (`sent`, `failed`), `attempts`, `error`, the alert's message. Kept 30 days |

Rules (`ALERT_RULE_TYPES`, defaults in `ALERT_RULE_DEFAULTS`):

| Type | Threshold | Default | Checked |
| --- | --- | --- | --- |
| `device_offline` | minutes without a heartbeat | 10, warning | every 30 s; cleared by the next heartbeat |
| `device_high_temperature` | °C | 75, warning | on each heartbeat |
| `device_low_storage` | % free | 10, warning | on each heartbeat |
| `device_low_memory` | % free | 5, warning | on each heartbeat |
| `hotel_outage` | % of the hotel's TVs offline (hotels with 3 or more TVs) | 30, critical | every 30 s; one alert per hotel |

A TV or hotel has at most one unresolved alert per type. Turning a rule off resolves its unresolved
alerts. During a hotel's maintenance window no new alerts are raised for it; alerts that were open
stay open and still resolve. Rule and maintenance changes apply within 15 seconds.

Each raised alert (and each resolved one, for channels that want it) is sent to the enabled
channels whose severity and hotels match; alerts without a hotel go only to channels for every
hotel. A webhook receives a `POST` with `{ event, text, alert, sentAt }`, the headers
`X-HLE-Event` and `X-HLE-Signature: sha256=<hex HMAC-SHA256 of the body with the channel secret>`;
`text` is one readable line, which chat tools with incoming webhooks display. Any 2xx answer counts
as delivered; redirects are not followed. A delivery is tried 3 times (at once, after 10 s and after
60 s). Email goes through `SMTP_URL` from `SMTP_FROM`, with a link to the alerts page when
`ADMIN_URL` is set.

Recorded actions: `monitoring.rules_update`, `maintenance.create`, `maintenance.end`,
`maintenance.delete`, `notification.channel_create`, `notification.channel_update`,
`notification.channel_rotate_secret`, `notification.channel_delete`.

## Remote assistance

All routes need `remote.assist`; sessions on TVs outside the user's hotels answer 404.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/assist/sessions?deviceId=&open=true&page=&pageSize=` | `Paginated<AssistSession>`, newest first |
| POST | `/assist/sessions` | Body `{ deviceId }`. Starts a session, or returns the caller's own open one on that TV. 409 when the TV is offline, when someone else is already helping on it, or when the TV refuses or does not answer within 10 s |
| GET | `/assist/sessions/:id` | `AssistSession` |
| POST | `/assist/sessions/:id/end` | Ends it (`ended_by_staff`); 409 once ended |
| POST | `/assist/sessions/:id/logs` | Asks the TV for Hotel Launcher's recent log (up to 20 s) and keeps the newest 512 KB with the session; live sessions only |
| GET | `/assist/sessions/:id/logs` | The collected log as a `text/plain` attachment |
| POST | `/assist/screenshot` | Body `{ deviceId }`. One picture of what the TV shows now: `AssistScreenshot` (`image` as a JPEG data URL, `width`, `height`, `reach`, `takenAt`). 409 when the TV is offline, does not answer within 15 s, cannot capture, or a guest is checked in who has not allowed remote assistance on this TV during their stay. Never stored |

`AssistSession`: `deviceName`, `hotelName`, `roomNumber`, `startedBy`, `status`
(`waiting_consent`, `active`, `ended`), `consent` (`not_needed`, `pending`, `granted`, `granted_earlier`, `declined`),
`startedAt`, `endedAt`, `endReason` (`ended_by_staff`, `declined`, `consent_timeout`,
`tv_disconnected`, `tv_unreachable`, `time_limit`, `ended_on_tv`), `keyCount`, `capabilities`
(`screen` and `keys`: `full`, `launcher` or `none`; `foregroundApp`), `logsCollectedAt`, `logsBytes`.

When the TV's room is occupied the guest must allow the session on the TV first, once per stay
(later sessions in the same stay start at once with consent `granted_earlier`); it ends as
`declined`, or as `consent_timeout` when no answer arrives within about 75 s (the TV itself declines after 60 s). Live sessions end after
60 minutes. Screen frames are relayed to the people watching and never stored. Restarting the API
ends every open session.

A screenshot's `reach` is `full` when the TV captured the whole screen, whatever app is showing (the
assistance accessibility service on Android 11+, or the launcher's own adb access from "Allow
self-updates"), and `launcher` when it could only capture Hotel Launcher's own screen.

Recorded actions: `assist.screenshot`, `assist.start`, `assist.consent_granted`, `assist.consent_declined`, `assist.logs`,
`assist.end` (staff ending it, with the number of keys pressed).

## Guest messages

Messages from staff to a hotel's TVs, and emergency broadcasts. Messages follow the user's hotel
access (404 outside it). Reading needs `messages.read`, sending and templates `messages.send`;
emergency broadcasts, and ending them, also need `messages.emergency`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/messages?hotelId=&status=&page=&pageSize=` | `Paginated<GuestMessage>`, scheduled first, then newest. `status`: `scheduled`, `sent` (on TVs now), `expired`, `withdrawn` |
| POST | `/messages` | `MessageInput`, see below. Sends now or schedules. 422 when nothing it targets has a TV |
| GET | `/messages/:id` | `GuestMessage` |
| GET | `/messages/:id/recipients` | `MessageRecipient[]`: `deviceName`, `deviceStatus`, `roomNumber`, `guestName`, `deliveredAt`, `readAt`, `checkedOut` |
| POST | `/messages/:id/withdraw` | Removes a sent message from TVs, or cancels a scheduled one. 409 once withdrawn or expired |
| GET | `/messages/templates` | `MessageTemplate[]` by name |
| POST | `/messages/templates` | `{ name, kind, title, body, translations }`; names are unique (409) |
| PUT | `/messages/templates/:id` | Same body |
| DELETE | `/messages/templates/:id` | |

`MessageInput`: `kind` (`message` or `emergency`), `title` (up to 80 characters), `body` (up to 1,000),
`translations` (language code such as `it` or `en-GB` → `{ title, body }`), `hotelId`, `audience`
(`all`: every TV of the hotel; `occupied`: rooms with a checked-in guest; `floors` with `floors`;
`rooms` with `roomIds`; emergency broadcasts always go to `all`), `sendAt` (ISO time, or null for now;
up to 90 days ahead) and `expiresInMinutes` (15 minutes to 30 days, counted from sending).
`{guest}` and `{room}` in the text become each TV's guest name ("Guest" when nobody is checked in)
and room number. TVs show the translation for the guest's language, then the hotel's default
language, then the base text.

`GuestMessage` adds `hotelName`, `audienceLabel` ("Rooms 101, 102"), `status`, `sendAt`, `sentAt`,
`expiresAt`, `withdrawnAt`, `withdrawnBy`, `createdBy`, `createdAt` and `counts` (`tvs`, `delivered`,
`read`, `roomsWithoutTv`). The TVs are chosen when the message is sent; the API checks for due
scheduled messages every 30 seconds. A message sent to rooms or to occupied rooms belongs to the
guest staying there: it leaves the TV when that guest checks out.

Recorded actions: `message.send`, `message.schedule`, `message.withdraw`,
`message_template.create`, `message_template.update`, `message_template.delete`.

## Analytics

Usage reports built from what TVs upload, with stays and guest messages. Reports follow the user's
hotel access (404 outside it) and need `analytics.read`; exports need `analytics.export`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/analytics?hotelId=&from=&to=` | `AnalyticsReport` for the days `from` to `to` (YYYY-MM-DD, inclusive, at most 366), for one hotel or every hotel the user can see |
| GET | `/analytics/export?hotelId=&from=&to=&report=` | CSV of `daily` (viewing hours, launches, active TVs, occupancy per day), `channels` or `apps` (every row, not only the top 10) |

`AnalyticsReport`: `rooms`, `tvs`, `totals` (`viewingSeconds`, `channelSessions`, `appLaunches`,
`activeTvs`, `roomNights`, `occupancyPercent`, `messagesDelivered`, `messagesRead`), `previous` (the
same totals for the same number of days just before), `daily` (one row per day, zeros included),
`hourly` (24 rows), `channels` and `apps` (top 10). Days and hours are the hotel's own: a viewing
session is split where the hotel's clock reaches a new hour, so 21:40 to 23:10 counts against 21, 22
and 23 o'clock. Channels are counted by name across hotels. A room night is a hotel-local date on
which a stay was open from check-in to the day before check-out (a same-day stay counts its day).

Recorded actions: `analytics.export`.

## Administration

System settings, API keys, backups and system status.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/settings/public` | No sign-in: `platformName`, `supportEmail`, `supportPhone`, `passwordMinLength` for the sign-in page and password forms |
| GET | `/settings` | `settings.read`. `SettingsResponse`: `settings`, `updatedAt`, `updatedBy` |
| PUT | `/settings` | `settings.manage`. Any subset of `SystemSettings` (`requireTwoFactor` can only be turned on by someone who uses two-step sign-in); limits in `SETTING_LIMITS`; a non-zero audit retention under 90 days is refused. Takes effect within 10 seconds on every API process |
| GET | `/system` | `settings.read`. `SystemInfo`: version, database type and schema, row counts, hotels, TVs online, users, sessions, active keys, storage folders, the backup schedule, `jobs` (`queued`, `running`, `failed`, `succeededLastDay`, `oldestWaitingSeconds`) and `realtime` (`tvsConnected`, `adminClients` on this server) |
| GET | `/system/jobs?status=&type=&page=&pageSize=` | `settings.read` | Background jobs, newest first: `BackgroundJob` with `type`, `label`, `status` (`queued`, `running`, `succeeded`, `failed`), `attempts`, `maxAttempts`, `runAt`, `lastError`, `createdAt`, `finishedAt`. Finished jobs are kept 7 days |
| GET | `/system/jobs/types` | `settings.read` | Job types present, for the filter |
| POST | `/system/jobs/:id/retry` | `settings.manage` | Runs a failed job again with its tries counted afresh; 409 unless it failed. Audited as `job.retry` |
| GET | `/api-keys` | `apikeys.manage`. Every key with its status (`active`, `expired`, `revoked`), last use and creator |
| POST | `/api-keys` | `apikeys.manage`. `{ name, permissions, allHotels, hotelIds, expiresInDays }` (30, 90, 180, 365 or null) → `{ apiKey, secret }`; the secret is never shown again |
| POST | `/api-keys/:id/revoke` | `apikeys.manage`. Ends the key at once |
| GET | `/backups` | `backups.manage`. Newest first, with `restorable` (same database type and schema version as this server) |
| POST | `/backups` | `backups.manage`. `{ note }`; backs up the whole database now |
| POST | `/backups/upload` | `backups.manage`. Multipart field `backup` (a `.json.gz` made by the platform, up to 1 GiB) and `note`; the file is checked before it is listed |
| GET | `/backups/:id/download` | `backups.manage`. The gzipped file |
| DELETE | `/backups/:id` | `backups.manage` |
| POST | `/backups/:id/restore` | `backups.manage` and `system.maintenance`. Takes a `pre_restore` backup, then replaces every table in one transaction → `{ restored, safety }` |

**API keys.** Send the key in the `X-API-Key` header instead of `Authorization`. A key acts as the
user who made it: it holds the permissions chosen for it that the user still holds, limited to its
hotels and to the user's own hotel access, and stops working if the user is disabled. Keys can never
hold `apikeys.manage`, `backups.manage`, `system.maintenance`, `settings.manage`, role and user
changes, or `remote.assist`, and are not accepted on `/auth/*`. Requests made with a key are audited
under its user, with `metadata.apiKey`.

**Backups** are gzipped JSON lines: a header (format, database type, schema version, tables), then
each table's rows in foreign-key order. Migrations bookkeeping and the backup list itself are left
out. Uploaded files (APKs, media, logos) live in their folders and are not in the backup.

Recorded actions: `settings.update`, `apikey.create`, `apikey.revoke`, `backup.create`, `backup.upload`, `backup.download`,
`backup.delete`, `backup.restore`.

## Security

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/security` | `settings.read` | `SecurityOverview`: `checks` (`id`, `title`, `status`: `ok`/`warning`/`problem`, `detail`) for HTTPS, cookies, allowed origins, token key, stored secrets, two-step sign-in, audit log integrity, backups and API keys; user counts (with two-step sign-in, locked, must change password); sign-ins and lockouts in the last 24 hours with the addresses with most failures; active sessions; API keys; encryption key id and counts; the audit check |

Recorded actions: `auth.two_factor_enable`, `auth.two_factor_disable`, `auth.recovery_codes_regenerate`, `auth.recovery_code_used`, `user.two_factor_reset`; failed second steps are `auth.login` failures with reason `bad_second_factor`.

## Media and signage

Images and videos, playlists of them, and schedules that play a playlist on a hotel's TVs. The
library and playlists are shared by every hotel; schedules belong to one hotel and follow the
user's hotel access (404 outside it). Reading needs `media.read`, changes `media.manage`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/media/assets?kind=&search=` | `MediaAsset[]`, newest first. `kind` is `image`, `video` or `audio` |
| POST | `/media/assets` | Multipart, field `file`, optional `name`. PNG, JPEG or WebP up to 25 MB, fitted inside 1920×1080 and stored as JPEG with a 320×180 thumbnail; MP4 or WebM up to 1 GB, kept as uploaded after its size and length are read from the file; MP3, AAC, M4A or Ogg music up to 100 MB (for the welcome screen; playlists take images and videos only). 422 for anything else |
| GET | `/media/assets/:id` | `MediaAsset` |
| PATCH | `/media/assets/:id` | Body `{ name }` |
| DELETE | `/media/assets/:id` | 409 while a playlist or a hotel's welcome screen uses it |
| GET | `/media/playlists` | `Playlist[]` with their items and assets |
| POST | `/media/playlists` | Body `{ name, items: [{ assetId, durationSeconds }] }`, up to 100 items; `durationSeconds` (3–600) is how long an image shows, videos play to the end. Names are unique (409) |
| GET | `/media/playlists/:id` | `Playlist` |
| PUT | `/media/playlists/:id` | Same body. 403 when a hotel outside the user's access plays it |
| DELETE | `/media/playlists/:id` | 409 while a schedule plays it |
| GET | `/media/schedules?hotelId=&playlistId=` | `MediaSchedule[]` of the user's hotels, by hotel, then priority |
| POST | `/media/schedules` | `MediaScheduleInput`, see below |
| GET | `/media/schedules/:id` | `MediaSchedule` |
| PUT | `/media/schedules/:id` | `MediaScheduleInput` |
| DELETE | `/media/schedules/:id` | |

`MediaAsset`: `name`, `kind`, `mimeType`, `width`, `height`, `durationSeconds` (videos), `sizeBytes`,
`sha256`, `url` and `thumbnailUrl` (public, under `/media/library/`), `playlistCount`, `uploadedBy`,
`createdAt`. `Playlist`: `name`, `items` (`assetId`, `durationSeconds`, `asset`), `totalSeconds` (one
loop, null when a video's length is unknown), `scheduleCount`, `updatedBy`, `updatedAt`.

`MediaScheduleInput`: `name`, `hotelId`, `playlistId`, `placement` (`signage`: full screen whenever
the home screen shows, in its hours; `screensaver`: after the home screen has been idle
`idleMinutes`, 1–120), `tags` (TVs with any of them; empty for all the hotel's TVs), `startDate` and
`endDate` (hotel-local `YYYY-MM-DD` or null), `daysOfWeek` (0 = Sunday), `startTime` and `endTime`
(hotel-local `HH:mm`; equal means all day, a start after the end runs past midnight and belongs to the
day it starts), `priority` (0–100; when several are on for a TV the highest wins, then the latest
start date) and `enabled`. `MediaSchedule` adds `hotelName`, `hotelTimezone`, `playlistName`,
`deviceCount` (TVs it reaches), `updatedBy` and `updatedAt`.

TVs receive the schedules that reach them, not yet ended, in `DeviceConfig.media` and decide on their
own clock what plays. Every change to a schedule, to a playlist a hotel plays, or to a TV's tags pushes
`configChanged` to the TVs concerned.

Recorded actions: `media.upload`, `media.rename`, `media.delete`, `playlist.create`,
`playlist.update`, `playlist.delete`, `media_schedule.create`, `media_schedule.update`,
`media_schedule.delete`.

## Welcome screen

The screen a hotel's TVs show at power-on, one per hotel. It uses the hotel's own guest settings
(welcome messages, languages, Wi-Fi, check-out time, phone, logo and theme) and adds what is below.
Reading needs `hotels.read`, changing `hotels.update`; hotels outside the user's access are 404.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/hotels/:hotelId/welcome` | `hotels.read` | `WelcomeScreen`: `hotelId`, `settings` (`WelcomeScreenSettings`, the defaults until first saved), `assets` (the library files the settings name, by id: `name`, `kind`, `url`, `thumbnailUrl`), `updatedBy`, `updatedAt`, `webPageKey` (the web welcome page key, or null) |
| PUT | `/hotels/:hotelId/welcome` | `hotels.update` | Body: the whole `WelcomeScreenSettings`. 422 when a file is missing or of the wrong kind. Pushes `configChanged` to the hotel's TVs |
| POST/DELETE | `/hotels/:hotelId/welcome/web-page` | `hotels.update` | Creates or renews (POST) or switches off (DELETE) the hotel's web welcome page link: `{ key }` (null after DELETE). Renewing stops the old link at once |
| GET | `/welcome/weather?latitude=&longitude=&unit=` | `hotels.read` | `WeatherReport` for a place, for the preview. 503 `WEATHER_UNAVAILABLE` when Open-Meteo cannot be reached |
| GET | `/welcome/geocode?q=&language=` | `hotels.update` | Up to 8 places matching a name (`name`, `label`, `latitude`, `longitude`, `timezone`), from Open-Meteo geocoding |

**Web welcome page** (outside `/api/v1`, no sign-in): `GET /tv/:key` shows the welcome screen as a
view-only web page for Samsung and LG hotel TVs that open a web page at power-on instead of running
the launcher. `?room=101` adds that room's checked-in guest (name, language) when the screen shows
names; `?lang=de` picks a language. It shows the photo (whole, over a blurred copy), logo, the
welcome or seasonal message, clock, weather, Wi-Fi with its QR code, meal hours, check-out time and
the reception phone, and reloads itself every 5 minutes while the server answers. Plain ES5 and CSS
for older TV browsers. 404 for an unknown, renewed or switched-off key, or an inactive hotel.

`WelcomeScreenSettings`, each part with its own switch:

- `enabled`; `showOn`: `every_power_on`, `new_guest` (once per stay, at the first power-on after check-in) or `never` (TVs open on the guest menu).
- `photoAssetId`: library image behind the screen (null for the theme wallpaper); `showGuestName`, `showRoomNumber`.
- `wifi`: `{ enabled, showQr, security: WPA | WEP | nopass }`, for the hotel's guest Wi-Fi. The QR code joins phones to the network.
- `clock`: `{ enabled }`; `weather`: `{ enabled, latitude, longitude, locationName, unit }`.
- `checkOut`: `{ enabled }` (the hotel's check-out time); `breakfast`, `lunch`, `dinner`: `{ enabled, startTime, endTime, note }`.
- `reception`: `{ enabled, phone (empty for the hotel's phone), extension, callButton }`.
- `tiles`: up to 10 of `{ id, kind (about, hotel_info, dining, spa, nearby, custom), enabled, title, body, imageAssetId, items: [{ name, description, price }], links }`. Empty titles of built-in kinds use the kind's name in each language. `links`: up to 2 QR codes on the tile's page, `{ id, enabled, label, url (http or https) }`, e.g. "Book a table"; `enabled: false` hides one on the TVs.
- `promotions`: up to 20 of `{ id, enabled, title, body, imageAssetId, startDate, endDate, daysOfWeek, startTime, endTime }`, shown on their days until their end time.
- `intro`: `{ mode: none | video | music, videoAssetId, musicAssetId, volumePercent, maxSeconds (5–600) }`: a video before the screen, or music under it.
- `languageSwitcher`: `{ enabled }`, among the hotel's guest languages.
- `alarm`: `{ enabled, soundAssetId (library music, null for the TV's chime), volumePercent, snoozeMinutes (1–30), ringMinutes (1–30) }`: lets guests set a wake-up alarm on the TV.
- `streaming`: `{ enabled, apps: up to 40 of { packageName, label }, showOtherApps, hiddenPackages }`: the guest menu's Streaming card lists the listed apps installed on the TV first, in order, then (with `showOtherApps`) every other installed app except `hiddenPackages`.
- `opening`: `{ enabled, tagline, seconds (2–10) }`: the hotel's logo, or its initials and name, at each power-on before the welcome screen.
- `cast`: `{ enabled }`: the guest menu's "Cast to this TV" card, with steps to play videos from a phone over the TV's built-in Chromecast and a QR code to join the guest Wi-Fi.
- `returning`: `{ enabled, title, message }`: "Welcome back" for a guest with an earlier, finished stay at the hotel under the same name (case and spaces ignored). An empty title shows the built-in "Welcome back"; the message replaces the welcome message.
- `seasons`: up to 6 of `{ id, enabled, title, message, photoAssetId, startDate, endDate }`: between its dates (hotel-local, both included) a season's title, message and photo replace the welcome screen's.

`opening`, `cast`, `returning`, `seasons` and `links` may be left out of a PUT; they then take their defaults (off, none).

Text fields (`title`, `body`, `note`, `name`, `description`) are objects by language code, e.g.
`{ "en": "Spa", "de": "Wellness" }`; a missing language falls back to the hotel's default language.

`DeviceWelcome` in `DeviceConfig.welcome` is what the TV renders: `photoUrl`, `wifi` (`ssid`,
`password`, `security`, `showQr`, `qrPayload`), `showClock`, `weather` (`unit`, `locationName`; fetch
`GET /device/weather`), `checkOutTime`, `breakfast`, `lunch`, `dinner` (null when off), `reception`, enabled `tiles` with `imageUrl` and
titles in every offered language, `promotions` that have not ended (the TV shows today's), `intro`
(`mode`, `url`, `volumePercent`, `maxSeconds`), `languages`, `languageSwitcher`, and `labels`: the
screen's own words in each offered language, `alarm` (`soundUrl`, `volumePercent`, `snoozeMinutes`,
`ringMinutes`, or null when guests cannot set alarms), `streaming` (`apps`, `showOtherApps`,
`hiddenPackages`, or null when off), `opening` (`tagline`, `seconds`, or null when off), `cast`
(true to show the card), `returning` (`title`, `message`, or null when off; used when
`DeviceConfig.guest.returning` is true) and `seasons` that have not ended (`id`, `title`, `message`,
`photoUrl`, `startDate`, `endDate`; the TV shows today's). Each tile carries its shown QR codes as `links` (`id`, `label`, `url`).

Recorded action: `welcome.update`.

### Wake-up alarms

One alarm per room, set by the guest on the TV or by staff. Every TV in the room rings at the
hotel-local `time`; one-time alarms are removed after ringing, daily ones move to the next day, and
all are removed at check-out. `DeviceConfig.wakeUpAlarm` is the room's alarm (`id`, `time`, `date`,
`repeatDaily`, `updatedAt`), or null when there is none or the hotel's alarm is off.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/hotels/:hotelId/wake-up-alarms` | `rooms.read` | `WakeUpAlarm[]` by time: `roomId`, `roomNumber`, `guestName`, `time`, `date` (next ring), `repeatDaily`, `setBy` (`guest` or `staff`), `setByEmail`, `lastRangAt` |
| PUT | `/hotels/:hotelId/rooms/:roomId/wake-up-alarm` | `rooms.update` | Body: `time` (HH:MM), `repeatDaily`. Replaces the room's alarm; the next `time` from now in the hotel's time zone. Tells the room's TVs |
| DELETE | `/hotels/:hotelId/rooms/:roomId/wake-up-alarm` | `rooms.update` | 204 |
| PUT | `/device/alarm` | Device | The guest set the alarm on the TV. Same body; 409 when the TV has no room or the hotel's alarm is off |
| DELETE | `/device/alarm` | Device | The guest turned it off. 204 |
| POST | `/device/alarm/rang` | Device | Body: `alarmId`. The TV rang it: a one-time alarm is removed, a daily one moves on. 204 |

Recorded actions: `room.wake_up_set`, `room.wake_up_clear`.

## Realtime (Socket.IO)

Path `/socket.io`.

### `/admin` namespace

Authenticated with `auth: { token: <accessToken> }`; failed handshakes carry `err.data.code`.

| Direction | Event | Payload |
| --- | --- | --- |
| client → server | `subscribe:audit` (ack) | requires `audit.read` → `{ ok, error? }` |
| client → server | `subscribe:fleet` (ack) | requires `dashboard.read` or `devices.read`; joins the rooms of the user's hotels |
| server → client | `audit:created` | `AuditLogEntry` |
| server → client | `session:revoked` | `{ reason }`, then the socket is disconnected |
| server → client | `deviceOnline` / `deviceOffline` | `{ deviceId, hotelId }` |
| server → client | `deviceUpdates` | `Device[]`: TVs that changed, batched at most once a second |
| server → client | `alerts` | `Alert` (raised, acknowledged or resolved) |
| server → client | `commandUpdate` | `{ batchId, commandId, deviceId, hotelId, status }` whenever a TV's command changes status |
| client → server | `assist:join` (ack) | `{ sessionId }`; requires `remote.assist` and access to the TV's hotel → `{ ok, error? }`, then the current `assist:session` |
| client → server | `assist:leave` | `{ sessionId }` |
| client → server | `assist:key` (ack) | `{ sessionId, key }` with a key from `ASSIST_KEYS` → the TV's answer `{ ok, error? }` (5 s) |
| server → client | `assist:session` | `AssistSession`, to viewers whenever it changes |
| server → client | `assist:frame` | `{ sessionId, image (JPEG bytes), width, height, at }`, about once a second |

### `/device` namespace

Authenticated with `auth: { deviceId, secret }` from registration. A rejected TV gets
`err.data.code = "DEVICE_UNAUTHORIZED"` (removed or re-enrolled elsewhere) and should enroll again;
`"SERVER_ERROR"` means retry later.

| Direction | Event | Payload |
| --- | --- | --- |
| server → client | `registered` | `{ deviceId, hotelId, roomId, heartbeatIntervalSeconds }` |
| server → client | `configChanged` | none; fetch `/device/config` again |
| client → server | `heartbeat` (ack) | `{ launcherVersion?, launcherVersionCode?, managementMode?, ipAddress?, metrics: { cpuPercent?, memoryUsedMb?, memoryTotalMb?, storageUsedMb?, storageTotalMb?, temperatureC?, uptimeSeconds?, wifiRssi?, networkType?, foregroundApp? } }` → `{ ok, status }` |

| client → server | `heartbeat` also carries | `managementMode`: `device_owner`, `device_admin` or `standard` |
| server → client | `command` (ack) | `{ id, type, payload }` → the TV answers `{ status: "succeeded" \| "failed", message?, code? }` within 20 s |

| server → client | `assistStart` (ack) | `{ sessionId, staffName, needsConsent, consentSeconds }` → `{ ok, error? }` within 10 s |
| client → server | `assistConsent` | `{ sessionId, granted }` |
| client → server | `assistState` | `{ sessionId, screen, keys, foregroundApp }` |
| client → server | `assistFrame` | `{ sessionId, image, width, height }`: JPEG up to 600 KB, only while active |
| server → client | `assistKey` (ack) | `{ sessionId, key }` → `{ ok, error? }` |
| server → client | `assistLogs` (ack) | `{ sessionId }` → `{ ok, text?, error? }` |
| server → client | `assistEnd` | `{ sessionId, reason }` |
| client → server | `assistEnded` | `{ sessionId }`: the TV stopped the session |

A TV gets its waiting commands, oldest first and one at a time, when it connects and whenever a new
one is sent. Each command is delivered at most once: a TV that does not answer within 20 s has the
command marked failed (it is not sent again). Failure codes used by the launcher: `NOT_DEVICE_OWNER`,
`NOT_DEVICE_ADMIN`, `APP_NOT_INSTALLED`, `NOT_LAUNCHABLE`, `VOLUME_FIXED`, `NOT_SUPPORTED`,
`INVALID_PAYLOAD`, `UNSUPPORTED`.
