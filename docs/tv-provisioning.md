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

## Device owner with adb

Android only accepts a device owner on a TV that has no accounts on it, usually straight after a
factory reset and before signing in to Google.

```bash
adb install -r app-release.apk
adb shell dpm set-device-owner com.hle.launcher/.security.LauncherAdminReceiver
```

`adb shell dumpsys device_policy` confirms it. The next heartbeat reports `device_owner` and restart,
clear-app-data and silent app installs start working. Without device owner, the TV shows the
hotel's apps only where they are already installed and reports `needs_device_owner` for the others. Clearing app data needs Android 9 (API 28); older TVs answer
`NOT_SUPPORTED`.

To remove the device owner, factory-reset the TV.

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
only for each new guest) and is always reachable from **Hotel guide** on the home screen. Power-on
videos and music stream from the server, so keep them short. The weather needs the server to reach
`api.open-meteo.com` (no account or key).
