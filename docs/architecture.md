# Architecture

## Backend (`apps/backend`)

Layered, with dependencies pointing inwards:

```
routes → controllers → services → repositories → database (Knex)
                          ↘ realtime event bus → socket (Socket.IO)
```

- **routes/** wire URLs to controllers and attach `authenticate` / `requirePermission` middleware.
- **controllers/** parse and validate input with zod (`utils/validation.ts`), call one service method, shape the HTTP response.
- **services/** hold business rules: password policy, lockout, token rotation, privilege-escalation guards, auditing. Services never touch `req`/`res`; they receive a `RequestContext` (actor, IP, user agent, request id).
- **repositories/** are the only code that writes SQL. Each accepts a connection or transaction so services can compose atomic changes.
- **models/** define row types and row → API mappers.
- **database/** holds the Knex instance, bundled migrations and the bootstrap (migrate, sync permissions/roles, create first admin).
- **realtime/event-bus.ts** is an in-process typed event bus. Services emit domain events (`audit.created`, `session.revoked`, `user.access_changed`); the socket layer fans them out.
- **socket/** hosts Socket.IO namespaces. `/admin` authenticates with the access token. `/device` carries TV heartbeats, settings pushes and remote commands.
- **Branding** (`services/theme.service.ts`): a theme row holds the draft; each publish appends a `theme_versions` row and points the theme at it, so rolling back is publishing an old row again. TVs read only published versions, resolved in `/device/config`. Wallpapers are content-addressed files under `media/themes/<id>/`; a file is deleted only when neither the draft nor any version uses it.
- **IPTV** (`services/iptv.service.ts`): `channel_lineups` hold `channels` (unique number per lineup) and `epg_programmes` keyed by XMLTV channel id, so the guide survives channel edits. Every channel change bumps the lineup `version` in the same transaction; TVs compare it with their cached list. M3U (`utils/m3u.ts`) and XMLTV (`utils/xmltv.ts`, a streaming SAX parser) are parsed on the server. Themes and lineups share the hotel assignment and access rules in `services/hotel-assignment.ts`.
- **Apps** (`services/app.service.ts`): `apps` hold `app_releases`; `hotel_apps` says which release each hotel installs, whether it is on the home screen and in what position; `device_apps` keeps each TV's last report. Uploaded APKs are streamed to disk, read with `utils/apk.ts` (binary manifest, and the label through `resources.arsc`) and kept by checksum under `APP_STORAGE_DIR` (`services/app-storage.ts`), outside the public media folder. A release in use cannot be deleted (`RESTRICT` foreign key and a 409 before it).
- **Launcher updates** (`services/ota.service.ts`): `launcher_builds` are launcher APKs stored like app releases (folder `launcher`); `ota_campaigns` point at a build (`RESTRICT`), with `ota_campaign_hotels` and `ota_device_states` (each TV's last report). Who a campaign reaches is computed, not stored: hotel, tags, then a fixed per-TV bucket under `rollout_percent`. Status changes are conditional updates (`transition`), so an automatic pause or completion never races an admin's action. Completion is checked on each TV report and when a heartbeat brings a new launcher version code.
- **Monitoring** (`services/monitoring.service.ts`, `services/notification.service.ts`): `alert_rules` hold the default rule set (scope `default`) and per-hotel overrides; `services/alert-rules.ts` caches them and the active `maintenance_windows` for 15 s, because every heartbeat reads them. Heartbeats evaluate the health rules; `evaluate()` in the 30 s fleet job raises offline and hotel-outage alerts. `AlertService` emits `alert.raised` and `alert.resolved`; the notification service, started with the server, sends them to matching `notification_channels` (signed webhooks, or email through nodemailer) and records each `notification_deliveries` row.
- **Remote commands** (`services/command.service.ts`): a command is stored as a batch plus one row per TV. The socket layer delivers queued rows to each connected TV one at a time; a row is claimed (`queued` → `sent`) with a conditional update before it is sent, so concurrent triggers never deliver it twice, and a TV that does not acknowledge within 20 s gets it marked failed rather than resent. Delivery runs in the API process holding the TV's socket, so the API runs as one process (see [deployment](deployment.md#monitoring)). `jobs/fleet.job.ts` expires rows past their TTL every 30 s.
- **Remote assistance** (`services/assist.service.ts`, `realtime/device-gateway.ts`): the device gateway knows which TVs have a socket in this process and sends them requests that wait for an answer. A session row in `assist_sessions` moves from `waiting_consent` (occupied rooms) to `active` to `ended`; the service keeps the open session per TV in memory so frames, which arrive about once a second, are checked without a database read and relayed through the event bus to the admin sockets in the session's room. Frames are never stored. The fleet job ends sessions past their consent or time limit, and startup ends any left open. Like command delivery, assistance needs the TV's socket in the same process.
- **Guest messages** (`services/message.service.ts`): `guest_messages` hold the text, its translations, the audience and the status (`scheduled`, `sent`, `withdrawn`; expiry is worked out from `expires_at`). Sending stores one `message_recipients` row per TV with its room and, for messages to rooms, the stay of the guest there; delivery and read times live on that row. Messages travel to TVs inside `/device/config`, so they survive reboots and offline periods like the rest of the settings, and each change pushes `configChanged` to the TVs concerned. Scheduled messages are claimed with a conditional update by the fleet job, so two API processes never send one twice.
- **Analytics** (`services/analytics.service.ts`): `usage_events` holds what TVs upload, one row per hour of the hotel's clock a viewing session covers, with the hotel-local date and hour stored beside the time, so reports are plain `GROUP BY`s on both databases and indexes on hotel and date serve them. Each TV event id is unique per TV (later hours get `#n`), which makes uploads safe to retry. Occupancy comes from `room_stays`, worked out per hotel in its time zone, and read rates from `message_recipients`. Usage past its retention (400 days by default, set in System settings) is purged hourly.
- **Media and signage** (`services/media-library.service.ts`): `media_assets` are files under `media/library/`, named by content hash so the same upload is stored once; images are resized with sharp, videos are kept as uploaded after `utils/video.ts` reads their size and length from the MP4 boxes or WebM elements (no ffmpeg). `playlists` hold ordered `playlist_items` and `media_schedules` point a playlist at a hotel, with tags, dates, weekdays, hours and a priority (`RESTRICT` keys, with a 409 before them, so nothing in use disappears). The server only sends a TV the schedules that reach it; which one plays is decided on the TV with the shared `activeSchedule` rules, so signage keeps running on the TV's clock when the server is away.
- **Welcome screen** (`services/welcome.service.ts`, `services/weather.service.ts`): `welcome_screens` holds one JSON settings document per hotel (switches per section, tiles, promotions, power-on media), read through `readWelcomeSettings` so settings saved before a new field still load. `welcome_screen_assets` lists the library files it uses (`RESTRICT`, and a 409 on delete before it). It reuses the hotel's own fields (welcome messages, Wi-Fi, check-out time, phone, languages) and travels to TVs as `welcome` in `/device/config`, resolved to URLs, offered languages and the screen's labels. Weather comes from Open-Meteo (no key) on the server, cached 30 minutes per place and served stale for up to 6 hours when the provider is down. "Call reception" raises a `guest_call_request` alert, so staff get it through the usual notifications. Wake-up alarms (`services/wake-up.service.ts`, table `wake_up_alarms`, one per room) are set by the guest's TV or by staff, reach the room's TVs as `wakeUpAlarm` in `/device/config`, roll over after ringing and are cleared at check-out.
- **Administration**: `system_settings` is a key/value table read through `services/settings.service.ts`, which merges it over the defaults (env values for sign-in, `DEFAULT_SETTINGS` for the rest) and caches it for 10 seconds; the password policy, sign-in, lockout and the hourly purge read it there. `api_keys` (with `api_key_hotels`) are checked by `authenticateUserOrApiKey` on the protected router, which builds the principal from the key's creator (`principal.service.ts`). `services/backup.service.ts` streams each table in foreign-key order (`database/introspect.ts`) into a gzipped JSON-lines file under `BACKUP_DIR`; a restore checks the header, takes a safety backup, deletes tables in reverse order and inserts in order in one transaction, then resets PostgreSQL sequences. One backup or restore runs at a time per process, and the hourly job takes the daily backup and keeps the newest N.
- **Security** (`security/`, `services/two-factor.service.ts`, `services/audit-chain.service.ts`, `services/security.service.ts`): `security/secret-box.ts` seals and opens secrets (AES-256-GCM with key ids); `security/encrypted-columns.ts` lists the encrypted columns and re-encrypts them on start and after a restore; repositories and mappers seal on write and open on read, so services see plain values. `security/totp.ts` implements RFC 6238 and recovery codes. Login is two calls when two-step sign-in is on: `AuthService.login` returns a challenge, `completeTwoFactor` issues the session. `requireAccountReady` (HTTP) and the admin socket share one check for a forced password change or two-step set-up. The audit chain is sealed by the maintenance job every 10 seconds (`seq`, `prev_hash`, `hash` on `audit_logs`). `middleware/transport.ts` enforces HTTPS and JSON bodies.
- **Background jobs** (`services/job-queue.service.ts`, `repositories/job.repository.ts`): `background_jobs` is a durable queue. A job type is defined once with its handler, tries and back-off; `enqueue` stores a job (optionally with a unique key, so the same work is queued once), and every server polls for due jobs and claims them (`FOR UPDATE SKIP LOCKED` on PostgreSQL, a transaction on SQLite), so several API processes share the work and never run a job twice. Failed jobs retry with a growing delay and end as `failed`, where the System page can run them again; jobs left `running` by a crash are taken back after 15 minutes, and finished ones are removed after 7 days. Alert notifications are sent as `notification.deliver` jobs.
- **jobs/** contains periodic work: marking silent TVs offline and evaluating offline and outage alerts every 30 s, and fleet snapshots every 5 minutes, run on a timer in each process. The hourly work (stale refresh tokens, history past retention: health readings 14 days, notification deliveries 30 days, connection events, usage and the audit log as set in System settings; finished jobs; image copies whose image is gone) and the daily backup are queued as one job of each kind per hour (`jobs/maintenance.job.ts`), so with several servers each runs once. Heartbeats are stored as health readings at most once per TV per 5-minute slot, enforced by a unique index so several API processes never store duplicates.
- **Caching and batching** (see [performance](performance.md)): `utils/ttl-cache.ts` keeps the hotel-wide part of TV settings for 60 s per hotel, dropped on `device.config_changed`; `utils/http-cache.ts` gives the TV endpoints ETags and 304s. `DeviceService.publish` gathers changed TVs for a second and emits one `devices.updated`, which the socket layer sends as `deviceUpdates` to the fleet rooms. `middleware/image-variants.ts` serves resized WebP copies of uploads for `?w=`. Rate limits (`middleware/rate-limit.ts`) count per TV, user or API key once the caller is known.

### Database portability

SQLite (development, tests) and PostgreSQL (production) run the same migrations. Conventions that keep them compatible:

- Primary keys are UUID strings generated in the application.
- Timestamps are written as ISO-8601 UTC strings and normalised on read (`utils/time.ts`).
- Case-insensitive search uses `LOWER(col) LIKE ? ESCAPE '\'` with user input escaped.
- JSON columns are written as strings and parsed on read.

The backend test suite runs against both engines in CI.

## Shared contracts (`packages/shared`)

The permission catalog, built-in roles, request/response types, password policy and socket event
maps live here, so the API, web admin and (by mirroring) the launcher agree on one definition.

## Web admin (`apps/frontend`)

```
src/api        typed REST clients (axios)
src/services   session store (in-memory access token, refresh single-flight), socket singleton
src/context    AuthContext (user, permissions, can()), ThemeModeContext (light/dark/system)
src/hooks      React Query hooks and mutations, socket hook, debounce
src/layouts    AppLayout (navigation filtered by permission), AuthLayout
src/components reusable UI: PageHeader, ConfirmDialog, QueryState, SortableHeader, PasswordField…
src/pages      feature pages
```

Each page is its own chunk (`utils/lazyPage.tsx`), loaded the first time it is opened. Long tables
use `useVirtualRows` (`components/VirtualRows.tsx`) and render only the rows in view past 100 rows.
`useFleetRealtime` patches `deviceUpdates` batches into the cached TV lists and refetches only when
a TV's status changes.

## Android launcher (`apps/android-launcher`)

Messages live in `messages/`: `MessageCenter` takes the messages from the configuration, drops
them as they expire on the TV's clock, opens a new one by itself when the home screen, signage or the
screensaver is showing (`MessageActivity`), and shows an emergency broadcast at once over the whole
screen with an alarm tone (`EmergencyActivity`); it comes back whenever the home screen shows until
the hotel ends it. Reads go to the server and are retried. `MessagePlan` holds the rules and is
unit-tested.

The welcome screen lives in `welcome/`: `WelcomeTrigger` notices the TV switching on (process start
and `SCREEN_ON`) and remembers the stay it was shown for and the language the guest picked;
`LauncherActivity` opens `WelcomeActivity` when the home screen comes up within 3 minutes of that.
It plays the power-on video or music with Media3, draws the Wi-Fi QR code with ZXing, and fetches the
weather from the server every 30 minutes. `WelcomePlan` holds the rules and is unit-tested.

The home screen (`launcher/LauncherActivity`) is a full-screen guest menu built by `home/HomeMenu`
(unit-tested): TV, streaming apps, the hotel's tiles, weather (`welcome/WeatherSource`), reception,
restaurant hours and the wake-up alarm, each opening `guide/GuideActivity`, `streaming/StreamingActivity`
or `alarm/AlarmSetActivity`. `home/HomeKeeper` claims the HOME role on device-owner TVs and brings the
launcher forward at boot and when the screen turns on; `home/SecretKeys` is the staff key sequence that
opens server settings once guests no longer see them. `alarm/WakeUpAlarms` arms the room's alarm with
`AlarmManager.setAlarmClock` (re-armed on every configuration), and `AlarmRingActivity` wakes the
screen and plays the hotel's music with a rising volume; `AlarmPlan` holds the timing rules.
`StreamingPlan` picks the installed apps the Streaming card lists. With the theme layout
`photo_tiles`, `home/MenuCardAdapter` draws the menu as large photo tiles (`item_photo_tile.xml`)
instead of small cards; with `full_photo`, `home/MenuTextAdapter` draws it as a list of names on the
left (`item_menu_text.xml`) and the photo behind follows the focused name. `welcome/SpecialWelcome`
picks the welcome screen's "Welcome back" or seasonal greeting. `welcome/OpeningActivity` shows the hotel's logo or name at power-on before
the welcome screen (`OpeningPlan`), `cast/CastActivity` explains casting from a phone (`CastPlan`),
and guide pages draw a tile's QR codes with `ui/QrCode`.

Usage lives in `analytics/`: the live TV player tells `ViewingTracker` when a picture is up and when
it stops (channel change, leaving the player, a playback error), which records sessions of 10 seconds
or more; the home screen records app launches. `UsageRecorder` keeps them in the `usage_events` Room
table (database version 2), uploads them a minute after something new and every 10 minutes, deletes
them once the server answers, and keeps at most 5,000 while the server is out of reach.

Signage lives in `signage/`: `SignageLibrary` downloads the items of the schedules in the config to
private storage, checks size and SHA-256, and removes files no schedule needs; `SignageController`
checks every 15 seconds and on home-screen changes which schedule is on (`MediaPlan`, unit-tested)
and opens `SignageActivity`, which loops images and videos with Media3. Any key except volume returns
to the home screen; signage comes back after 2 minutes without a key, the screensaver after its idle
time. Launcher updates wait for the home screen or signage, so TVs that always show signage still update.

Remote assistance lives in `assist/`: `AssistController` answers the session events on the fleet
socket, `ConsentActivity` asks a checked-in guest, `ScreenCapturer` sends JPEG frames,
`KeyPresser` carries out keys and `AssistAccessibilityService` (optional) extends both to other apps.
`AssistPlan` holds the pure rules (key routes, reach, frame size, log trimming) and is unit-tested.

Single `app` module organised by feature package (`launcher`, `settings`, `network`, `database`,
`device`, `boot`, `enrollment`, `fleet`, `security`).

- `enrollment`: while the TV has no credentials, `PairingRepository` announces it
  (`POST /device/pairing`), shows the pairing code on the home screen and polls until staff add it in
  the web admin; the secret it got when announcing becomes its device secret. Credentials are stored
  in Room with the secret encrypted by an Android Keystore AES-GCM key (`CredentialStore`), as is the
  pending ticket. Changing the server address forgets the credentials, and the TV asks again.
- `fleet`: `FleetService` is a foreground service (type `specialUse`) started from the home screen
  and at boot. It hosts `FleetConnection`, which keeps a Socket.IO connection to `/device` and sends
  heartbeats built by `MetricsCollector` (memory, storage, CPU from `/proc/stat` when readable,
  SoC temperature from thermal zones, uptime, network type, Wi-Fi RSSI, LAN IP). If the server
  rejects the credentials the TV forgets them and asks to be added again.
- `guest`: `GuestConfigRepository` loads `GET /device/config` on connect and on every `configChanged`
  push and caches it in Room, so the home screen renders straight after a reboot. `GuestContent`
  picks the welcome message for the checked-in guest's language, then the TV's, and adds a personal
  greeting (`GuestGreeting`) when a guest is checked in; `LogoLoader` caches the content-addressed logo.
- `commands`: `FleetConnection` receives `command` events and hands them to `CommandExecutor`, which
  checks the payload and the launcher's `ManagementMode` and calls `DeviceControls`
  (`AndroidDeviceControls`: AudioManager, DevicePolicyManager, wake lock, leanback launch intents).
  The answer is sent as the event's acknowledgement; a restart runs a second after answering.
  `security/LauncherAdminReceiver` is the device admin component.
- `branding`: `ThemeStyle` turns the config's `branding` into colours, font, clock format, layout and
  what is shown; `WallpaperLoader` caches the wallpapers through `MediaCache` (content-addressed, so
  never stale) and `LauncherViewModel` runs the slideshow, which the home screen cross-fades.
- `iptv`: `IptvRepository` keeps the channel list (Room) and a day of programme guide (a file, too
  big for a Room row) in step with `config.iptv`. `PlayerActivity` plays streams with Media3
  ExoPlayer (HLS, DASH, RTSP, RTMP, MPEG-TS over HTTP or UDP multicast, and RTP multicast through
  `RtpDataSource`) with channel up/down, number entry, a channel list and a now/next banner.
  `ChannelNavigator`, `NumberEntry`, `GuideIndex` and `SyncPlan` hold the logic and are unit tested.

- `apps`: `AppManager` follows `config.apps`: it downloads the hotel's release with the device
  credentials, checks size and SHA-256, and installs it through `PackageGateway` (PackageInstaller
  sessions as device owner, or `LocalAdb`, an adb client on `127.0.0.1:5555` the TV allowed once;
  a rollback uninstalls the newer version first). `InstallRoute` picks the route; TVs with none
  report `needs_device_owner`. Failed installs retry with a
  back-off from 5 minutes to 6 hours. It reports to `/device/apps/report` whenever a state changes,
  including apps added or removed by hand. `AppPlan` holds the decisions and is unit tested. The
  home screen shows the hotel's installed apps in its order, with dashboard icons from `MediaCache`.

- `ota`: `OtaManager` follows `config.ota`. Inside the campaign's window (in the hotel's time zone),
  only while the home screen is in front (`homeVisible`, set by `LauncherActivity`) and only by a
  silent `InstallRoute` (device owner, `LocalAdb`, or a self-update on Android 12+), it downloads the build through `ApkDownloader` (shared with `AppManager`), checks it
  and installs it over itself through `PackageGateway`. Android then restarts the launcher;
  `BootReceiver` (`MY_PACKAGE_REPLACED`) brings the fleet connection back, and the new version
  reports `updated` and sends its version code in heartbeats. Failures retry with the same back-off
  as apps. `OtaPlan` holds the decisions and is unit tested.

Dependencies are wired in `AppContainer`.
