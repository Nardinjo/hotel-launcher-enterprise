# TV installer (for a laptop on the hotel's network)

A small program you run on a laptop while you are at the hotel, on the same Wi-Fi or cable as the
TVs. For each TV it:

1. finds the TV, by scanning the network or by the IP address you type;
2. installs Hotel Launcher on it (or updates it) from the latest release, over adb;
3. makes Hotel Launcher the TV's home screen;
4. adds the TV straight to the room you choose, so it does not wait under
   **TV fleet → New TVs waiting to be added**.
5. lets the TV install later launcher updates and apps from the web admin by itself: the TV asks
   **Allow USB debugging?** once more, now for Hotel Launcher. Tick **Always allow** and choose **OK**.
   Leave Network debugging on afterwards.

A guest checked in to that room then sees their name on the TV.

The web admin in a browser cannot do this on its own: it runs on the server, which cannot see the
hotel's local network, and browsers are not allowed to scan it. The laptop can.

## What you need

- **Python 3**. On a Mac, type `python3 --version` in Terminal. If a window offers to install the
  developer tools, accept it.
- **adb**. On a Mac with Homebrew: `brew install android-platform-tools`.
- On each TV, once: **Settings → Device Preferences → About**, press **Build** 7 times to unlock
  Developer options, then in **Developer options** turn on **USB debugging** and **Network debugging**
  (some TVs call it **ADB over network**). The first time, the TV asks **Allow USB debugging?**:
  tick **Always allow from this computer** and choose **OK**.
- A web admin account that can add TVs (Administrator, or a role with "Update TVs").

## Run it

```sh
curl -fsSLO https://raw.githubusercontent.com/Nardinjo/hotel-launcher-enterprise/main/tools/tv-installer/hle-tv-installer.py
```

```sh
python3 hle-tv-installer.py
```

It asks for your web admin email and password (and the two-step code if you use one), which hotel
you are in, and then:

```
What do you want to do?
  1. Find TVs on this network
  2. Type a TV's IP address
  3. Quit
```

**Find TVs** lists the TVs that have adb turned on, TVs already running Hotel Launcher that wait to be
added, and this hotel's TVs that were added before. **Type a TV's IP address** is for a TV the scan
does not find; the TV shows its address under **Settings → Network**. Then type the room number. A
room that does not exist yet can be created on the spot.

A TV that was added before is moved to the room you type. A TV that waits to be added but has adb
off is added without installing anything.

## Options

| Option | What it does |
| --- | --- |
| `--ip 192.168.1.101` | Set up this TV and stop. Repeat it for several TVs. |
| `--hotel "Hotel Name"` | Skip the hotel question. |
| `--subnet 192.168.0.0/24` | Scan this network instead of the laptop's own. |
| `--server https://…` | Another server (default: the production server). |
| `--apk file.apk` | Install this APK instead of downloading the latest release. |
| `--adb /path/to/adb` | Where adb is, when it is not found by itself. |
| `--no-home` | Do not make Hotel Launcher the home screen. |

An API key (web admin → API keys) can replace the password: set `HLE_API_KEY` before
running.

## When something goes wrong

- **Could not connect to the TV**: Network debugging is off on the TV, or the laptop is on another
  network (for example a guest Wi-Fi that keeps devices apart). Try the cable or staff network.
- **The TV did not show up on the server**: the TV has no internet access, or reaches the server
  through another network. Type the code shown on the TV when asked, or add it in the web admin.
- **Signed with a different key**: the TV has a test build of Hotel Launcher. The tool offers to
  replace it with the official one.

## Tests

```sh
python3 -m unittest discover -s tools/tv-installer
```

The end-to-end test drives the tool against a real API and a simulated TV (`testdata/fake-adb`). It
runs when `HLE_TEST_SERVER` points at `npm run test-server -w @hle/backend`.
