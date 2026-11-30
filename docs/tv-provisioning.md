# Provisioning TVs for remote control

The launcher runs in one of three modes. It reports its mode in every heartbeat, and the web admin
shows it on the TV's **Commands** tab. The mode decides which remote commands work.

| Mode | How it gets there | Commands that work |
| --- | --- | --- |
| Standard app | Installed normally | Reload settings, go to home screen, volume, mute, open app, screen on |
| Device admin | The person installing the TV accepts the admin prompt in Android settings | The above plus screen off |
| Device owner | Provisioned on a factory-reset TV (below) | Everything, including restart and clearing app data |

A command a TV cannot carry out is answered as failed with a reason, such as
`NOT_DEVICE_OWNER`, and shows up that way in **Remote commands**. Nothing is retried silently.

## Setting up TVs from the web admin, through another TV

Once one TV of a hotel runs Hotel Launcher 1.1.6 or newer, the others need no laptop. On each new
TV, turn on Developer options, then **USB debugging** and **Network debugging**. Then in the web
admin open the hotel's room and press **Add TV to this room** (or **TV fleet > Add TV > Find on the
hotel network** and pick the hotel). A switched-on TV of that hotel with launcher 1.1.6+ looks for new
TVs straight away; press **Install** next to the new one. (The same list is on that TV's **Other
TVs** tab.) A TV that already has Hotel Launcher but is not added yet shows **Add** instead. At the new TV, tick **Always
allow** and press **OK** when it asks "Allow USB debugging?", and once more at the end, for its own
updates. The launcher TV installs its own APK, makes it the home screen and turns off the adb key
timeout, as the laptop installer does, and the web admin adds the TV to the room when it appears.
**Update** next to a TV that already has an older launcher (such as 1.1.2) updates it the same way.
Only addresses on the hotel's own network (192.168, 10, 172.16-31) are accepted.

## Setting up TVs from a laptop at the hotel

On site, the [TV installer](../tools/tv-installer/README.md) does the adb steps for you: run it on a
laptop on the hotel's network, let it find the TVs (or type a TV's IP address), and pick a room for
each. It installs or updates Hotel Launcher from the latest release, makes it the home screen, and
adds the TV straight to that room, so it never waits under **New TVs waiting to be added**.

## Updates and apps without device owner

A TV does not need device owner to install launcher updates and the hotel's apps from the web admin.
The launcher picks the first of these that works on the TV:

1. **Device owner**: Android installs silently.
2. **adb on the TV itself**: the TV has Network debugging on (the TV installer needs it anyway) and
   has allowed Hotel Launcher's own adb key once. The launcher then installs through adb on
   `127.0.0.1:5555`, which Android does silently, like the installer does from a laptop.
3. **Android 12 and newer**: the launcher may update itself without asking anyone (launcher updates
   only, not other apps).

The TV installer sets up the second one at the end of each TV: the TV asks **Allow USB debugging?**
once more, now for Hotel Launcher, and someone ticks **Always allow** and presses **OK**. It also
turns off Android's "forget adb keys after 7 days" timeout and allows the launcher to install apps.
By hand, from a laptop connected to the TV:

```bash
adb shell appops set com.hle.launcher REQUEST_INSTALL_PACKAGES allow
adb shell settings put global adb_allowed_connection_time 0
adb shell am broadcast -a com.hle.launcher.action.ALLOW_LOCAL_ADB -n com.hle.launcher/.apps.AdbSetupReceiver
```

Without a laptop: on a TV that already runs launcher 1.1.4 or newer, open it in the web admin
(TV fleet, then the TV, Commands tab) and press **Allow self-updates**. Someone at the TV presses OK
with the remote. Older launchers need the TV installer once, since they cannot update themselves.

Then press OK on the TV. `...action.LOCAL_ADB_STATUS` answers `result=10` once it is allowed (11 while
the TV asks, 12 not allowed, 13 Android older than 8). The launcher never connects to adb before
this, so guests never see the question. Turning Network debugging off, or revoking USB debugging
authorizations on the TV, stops it; launcher updates then show **Needs setup** in the web admin
(the wire state stays `needs_device_owner`).

## Device owner with adb

Android only accepts a device owner on a TV that has no accounts on it, usually straight after a
factory reset and before signing in to Google.

```bash
adb install -r app-release.apk
adb shell dpm set-device-owner com.hle.launcher/.security.LauncherAdminReceiver
```

`adb shell dumpsys device_policy` confirms it. The next heartbeat reports `device_owner` and restart,
clear-app-data and silent app installs start working. Without device owner, the TV shows the
hotel's apps only where they are already installed and reports `needs_device_owner` for the others,
unless adb on the TV itself is set up (above). Clearing app data needs Android 9 (API 28); older TVs answer
`NOT_SUPPORTED`.

To remove the device owner, factory-reset the TV.

## Home screen at power-on

On a device-owner TV the launcher makes itself the home app, so the TV opens on it after power-on
and the Home key returns to it. On other TVs, set it once with adb, and allow it to come to the front
when the TV wakes:

```bash
adb shell cmd package set-home-activity com.hle.launcher/.launcher.LauncherActivity
adb shell appops set com.hle.launcher SYSTEM_ALERT_WINDOW allow
```

Some TVs, like many Changhong and TCL models, also have a **Settings → Apps → Default apps → Home**
or **Boot app** setting; choose Hotel Launcher there.

Once the TV has connected to the server, guests no longer see the server address or settings. Staff
open them by pressing **Up Up Down Down Left Right Left Right** on the remote on the home screen.

## Device admin only

Open **Settings → Security → Device admin apps** on the TV and enable Hotel Launcher. This is
enough to turn the screen off remotely, but not to restart.

## Larger rollouts

For more than a handful of TVs, use the TV vendor's provisioning tools (QR or NFC provisioning,
or the hospitality mode most hotel TV vendors offer) with the component name
`com.hle.launcher/.security.LauncherAdminReceiver`.

## Launcher updates

Launcher updates install silently only on device-owner TVs; other TVs show up as "Needs device
owner" in the campaign. Android accepts an update only when it is signed with the same key as the
installed launcher, so sign every release build with one key and keep it safe: TVs signed with a lost
key must be reinstalled by hand.

## Remote assistance

Without extra setup, staff see and drive Hotel Launcher's own screens (home screen, live TV) and
can change the volume and go home from any app. To see the whole screen (Android 11 and later) and
move around in other apps, turn on the Hotel Launcher assistance service once per TV:

```bash
adb shell settings put secure enabled_accessibility_services com.hle.launcher/com.hle.launcher.assist.AssistAccessibilityService
adb shell settings put secure accessibility_enabled 1
```

or enable it under **Settings → Accessibility → Hotel Launcher** on the TV. This overwrites other
accessibility services set the same way, so include them in the list (separated by `:`) if the TV
uses any. In a session, the web admin shows what the TV can currently share.

TVs where the launcher has its own adb access (**Allow self-updates**, see above) also share the
whole screen, whatever app is showing, on any Android version from 8, and staff's key presses
(arrows, OK, menu, back) work in every app like the real remote.

### Screenshots

**See the screen now** on a TV's page in the web admin shows a picture of what the TV has on screen
at that moment, with a Download button. It reaches the same screens as remote assistance. While a
guest is checked in to the TV's room it is refused, unless the guest allowed remote assistance on
that TV during their stay. TVs need a Hotel Launcher released after 1.1.6; older ones do not answer.

## Signage and screensaver

TVs need no setup for signage: schedules arrive with the settings, and the files are downloaded
in the background (keep a few GB free on TVs that play long videos). A signage schedule fills the
screen whenever the home screen shows in its hours, which suits lobby, restaurant and spa screens; tag
those TVs (for example `lobby`) and choose the tag in the schedule. A guest or staff member pressing a
key returns to the home screen, and signage resumes after 2 minutes. A screensaver starts after the home
screen has been left alone for the schedule's idle time, plays muted, and ends with any key.

## Messages and emergency broadcasts

Messages need no setup. A new message opens on its own when the TV is on the home screen, signage or
the screensaver; otherwise the guest finds it under **Messages** on the home screen. Emergency
broadcasts appear at once over any app on device-owner TVs (Android only lets the device owner open a
screen over other apps); on other TVs they appear as soon as the home screen shows, and keep coming
back until the hotel ends them.

## Welcome screen

The welcome screen needs no setup on the TV. Switch it on and fill it in under **Hotels > Welcome
screen**; TVs pick up changes within a minute. It opens when a TV is switched on (or, if you choose,
only for each new guest, or never) and is followed by the guest menu: TV, streaming apps, about
the hotel, weather, reception, restaurant hours and menu, and the wake-up alarm, each editable on the
same page. Power-on
videos and music stream from the server, so keep them short. The weather needs the server to reach
`api.open-meteo.com` (no account or key).

The **Opening screen** shows the hotel's logo (or its initials and name in large capitals) for a few
seconds each time a TV is switched on, before the welcome screen. Any remote key skips it.

Each quick tile can carry up to two **QR codes**, for example "Book a table" and "Full menu". Guests
scan them with their phone camera; switch one off to hide it without deleting it.

## Casting from a phone

TVs with built-in Chromecast can show a **Cast to this TV** card (Hotels > Welcome screen > Cast to
this TV). It shows a QR code that joins the guest Wi-Fi, then tells guests to open an app such as
Netflix or YouTube and tap its cast button to pick the TV by its name (the TV's device name, under
Android settings > Device preferences > About). Phones find a TV only on the same network, so the
hotel network must let each room's phones reach that room's TV only: ask your network provider for
client isolation with per-room casting (often called a cast gateway or mDNS per room). Otherwise
guests can see, and cast to, other rooms' TVs.

## Wake-up alarm and streaming apps

Guests set the alarm from the **Wake-up alarm** card; reception can set or clear any room's alarm
under **Hotels > Welcome screen > Wake-up alarms**. The TV wakes its screen and plays the hotel's alarm
music (or a chime), starting softly, with Snooze and Stop. A TV that is unplugged at the alarm time
cannot ring, so remind guests that the TV must stay on standby.

The **Streaming** card lists the apps installed on the TV, such as Netflix, YouTube, Klani Im,
DigitAlb or an IPTV player. The hotel's chosen apps come first, in its order; their package names are
listed on each TV's **Apps** tab in the TV fleet.
