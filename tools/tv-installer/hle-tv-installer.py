#!/usr/bin/env python3
"""
Hotel Launcher TV installer.

Run it on a laptop that is on the hotel's network (same Wi-Fi or cable as the TVs):

    python3 hle-tv-installer.py

It signs in to the server, then for each TV you pick (found by scanning the network, or by typing
its IP address) it installs or updates Hotel Launcher over adb, makes it the home screen, and adds
the TV straight to the room you choose. The TV then skips "New TVs waiting to be added", and a guest
checked in to that room sees their name on it.

Needs only Python 3 and adb (Android platform tools). No other packages.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import getpass
import hashlib
import ipaddress
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, Optional

DEFAULT_SERVER = "https://77-216-148-26.sslip.io"
API_PREFIX = "/api/v1"
GITHUB_REPO = "Nardinjo/hotel-launcher-enterprise"
PACKAGE = "com.hle.launcher"
HOME_ACTIVITY = f"{PACKAGE}/.launcher.LauncherActivity"
ADB_PORT = 5555
# The TV announces itself within seconds of starting; give slow TVs and networks some room.
ANNOUNCE_WAIT_SECONDS = 90
# Hotel Launcher's own adb key: once the TV allows it, the launcher installs updates from the web admin itself.
ALLOW_ADB = f"am broadcast -a {PACKAGE}.action.ALLOW_LOCAL_ADB -n {PACKAGE}/.apps.AdbSetupReceiver"
ADB_STATUS = f"am broadcast -a {PACKAGE}.action.LOCAL_ADB_STATUS -n {PACKAGE}/.apps.AdbSetupReceiver"
ADB_ALLOWED, ADB_WAITING, ADB_NOT_ALLOWED, ADB_UNSUPPORTED = 10, 11, 12, 13
ALLOW_WAIT_SECONDS = 120
CACHE_DIR = os.path.join(os.path.expanduser("~"), ".hle-tv-installer")
USER_AGENT = "hle-tv-installer/1.0"


# --------------------------------------------------------------------------------------------
# Small helpers (kept free of I/O so they can be tested)
# --------------------------------------------------------------------------------------------


class InstallerError(Exception):
    """A problem we can explain to the person running the tool."""


def is_valid_ipv4(text: str) -> bool:
    try:
        return isinstance(ipaddress.ip_address(text.strip()), ipaddress.IPv4Address)
    except ValueError:
        return False


def is_local_address(ip: str) -> bool:
    """A hotel network address (192.168.x.x, 10.x.x.x, 172.16-31.x.x), never one on the open internet."""
    return ipaddress.ip_address(ip).is_private


NOT_LOCAL = (
    "{ip} is an internet address, not one on the hotel's network. Run this tool on a laptop at the hotel, "
    "connected to the same Wi-Fi or cable as the TVs (not on the server)."
)


def parse_tv_address(text: str) -> tuple[str, int]:
    """'192.168.1.101' or '192.168.1.101:5555' -> ('192.168.1.101', 5555)."""
    text = text.strip()
    host, _, port = text.partition(":")
    if not is_valid_ipv4(host):
        raise ValueError(f"'{text}' is not an IP address like 192.168.1.101")
    if not is_local_address(host):
        raise ValueError(NOT_LOCAL.format(ip=host))
    if port:
        if not port.isdigit() or not 0 < int(port) < 65536:
            raise ValueError(f"'{port}' is not a port number")
        return host, int(port)
    return host, ADB_PORT


def subnet_hosts(local_ip: str, prefix: int = 24) -> list[str]:
    """The other addresses on the laptop's network (a /24 by default, as on almost every hotel Wi-Fi)."""
    if not is_local_address(local_ip):
        raise InstallerError(NOT_LOCAL.format(ip=local_ip))
    net = ipaddress.ip_network(f"{local_ip}/{prefix}", strict=False)
    if net.num_addresses > 4096:
        raise InstallerError(f"The network {net} is too big to scan. Use --subnet with a smaller range, such as {local_ip}/24.")
    return [str(h) for h in net.hosts() if str(h) != local_ip]


def parse_version_code(dumpsys: str) -> Optional[int]:
    """versionCode of the installed launcher from `dumpsys package`, or None when it is not installed."""
    match = re.search(r"versionCode=(\d+)", dumpsys)
    return int(match.group(1)) if match else None


def installed_for_user(dumpsys: str, user: int) -> bool:
    """
    Whether `dumpsys package` shows the app installed for this Android user. TVs can have several
    users (some makers run the TV screen as a second user), and an app can exist for one and not
    another. Older Android prints no per-user lines: then the package being listed is enough.
    """
    lines = re.findall(r"^\s*User (\d+):.*?installed=(true|false)", dumpsys, re.M)
    if not lines:
        return "versionCode=" in dumpsys
    return any(int(u) == user and flag == "true" for u, flag in lines)


def parse_current_user(text: str) -> int:
    """`am get-current-user` prints the user on screen, such as 0 or 10; 0 when it cannot tell."""
    match = re.search(r"^\s*(\d+)\s*$", text or "", re.M)
    return int(match.group(1)) if match else 0


def version_code_from_release_body(body: str) -> Optional[int]:
    """The release notes say "(version code 1010099)"."""
    match = re.search(r"version code (\d+)", body or "")
    return int(match.group(1)) if match else None


def broadcast_result(output: str) -> Optional[int]:
    """'Broadcast completed: result=10' -> 10; None when the TV did not answer."""
    m = re.search(r"Broadcast completed: result=(-?\d+)", output)
    return int(m.group(1)) if m else None


def find_pending_for_ip(pending: Iterable[dict], ip: str, before: Optional[dict[str, str]] = None, model: Optional[str] = None) -> Optional[dict]:
    """
    The waiting TV that announced itself from this IP address. When the same TV announced itself more
    than once (for example after a reinstall), its newest announcement wins.

    `before` maps waiting-TV ids to their lastSeenAt from earlier; when given, only announcements that
    are new or were heard from since then count, so a TV that went quiet is not mistaken for this one.
    With `model`, a TV of that model is preferred: another hotel may have a TV at the same address.
    """
    matches = [p for p in pending if (p.get("ipAddress") or "").strip() == ip]
    if before is not None:
        matches = [p for p in matches if p.get("id") not in before or (p.get("lastSeenAt") or "") > before[p["id"]]]
    if model:
        same_model = [p for p in matches if (p.get("model") or "").strip().lower() == model.strip().lower()]
        matches = same_model or matches
    if not matches:
        return None
    return max(matches, key=lambda p: (p.get("firstSeenAt") or "", p.get("lastSeenAt") or ""))


def pending_snapshot(pending: Iterable[dict]) -> dict[str, str]:
    return {p["id"]: p.get("lastSeenAt") or "" for p in pending if p.get("id")}


def find_pending_for_code(pending: Iterable[dict], code: str) -> Optional[dict]:
    wanted = re.sub(r"[^0-9A-Z]", "", code.upper())
    for p in pending:
        if re.sub(r"[^0-9A-Z]", "", (p.get("pairingCode") or "").upper()) == wanted and wanted:
            return p
    return None


def find_device_for_ip(devices: Iterable[dict], ip: str) -> Optional[dict]:
    """The server search matches parts of addresses (".1.10" finds ".1.101"), so match exactly here."""
    matches = [d for d in devices if (d.get("ipAddress") or "").strip() == ip]
    if not matches:
        return None
    return max(matches, key=lambda d: d.get("lastSeenAt") or "")


def find_room(rooms: Iterable[dict], number: str) -> Optional[dict]:
    wanted = number.strip().lower()
    for r in rooms:
        if (r.get("number") or "").strip().lower() == wanted:
            return r
    return None


def say(text: str = "") -> None:
    print(text, flush=True)


def ask(prompt: str, default: Optional[str] = None) -> str:
    suffix = f" [{default}]" if default else ""
    try:
        answer = input(f"{prompt}{suffix}: ").strip()
    except EOFError:
        raise KeyboardInterrupt
    return answer or (default or "")


def ask_yes(prompt: str, default: bool = True) -> bool:
    hint = "Y/n" if default else "y/N"
    answer = ask(f"{prompt} ({hint})").lower()
    if not answer:
        return default
    return answer.startswith("y")


# --------------------------------------------------------------------------------------------
# Server
# --------------------------------------------------------------------------------------------


class ApiError(InstallerError):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code


class Server:
    def __init__(self, base_url: str, api_key: Optional[str] = None):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.token: Optional[str] = None
        self._relogin: Optional[Callable[[], None]] = None

    def request(self, method: str, path: str, body: Any = None, query: Optional[dict] = None, auth: bool = True, _retry: bool = True) -> Any:
        url = self.base_url + API_PREFIX + path
        if query:
            url += "?" + urllib.parse.urlencode({k: v for k, v in query.items() if v is not None})
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Accept", "application/json")
        req.add_header("User-Agent", USER_AGENT)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        if auth:
            if self.api_key:
                req.add_header("X-API-Key", self.api_key)
            elif self.token:
                req.add_header("Authorization", f"Bearer {self.token}")
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                raw = res.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            try:
                err = json.loads(e.read() or b"{}").get("error", {})
            except ValueError:
                err = {}
            # Sign-ins last 15 minutes; sign in again once and repeat the request.
            if e.code == 401 and auth and _retry and self._relogin and not self.api_key:
                self._relogin()
                return self.request(method, path, body, query, auth, _retry=False)
            raise ApiError(e.code, err.get("code", ""), err.get("message") or f"The server answered {e.code}") from None
        except urllib.error.URLError as e:
            if isinstance(e.reason, ssl.SSLCertVerificationError):
                raise InstallerError(
                    "Python could not check the server's certificate. On a Mac with Python from python.org, open "
                    "Applications > Python 3 and double-click 'Install Certificates.command', then try again."
                ) from None
            raise InstallerError(f"Could not reach {self.base_url}: {e.reason}. Is the laptop connected to the internet?") from None

    def sign_in(self, email: str, password: str, code_prompt: Callable[[], str]) -> dict:
        result = self.request("POST", "/auth/login", {"email": email, "password": password}, auth=False)
        if result.get("twoFactorRequired"):
            result = self.request("POST", "/auth/login/two-factor", {"challengeToken": result["challengeToken"], "code": code_prompt()}, auth=False)
        self.token = result["accessToken"]
        return result.get("user") or {}

    def all_pages(self, path: str, query: Optional[dict] = None, limit: int = 2000) -> list[dict]:
        items: list[dict] = []
        page = 1
        while len(items) < limit:
            res = self.request("GET", path, query={**(query or {}), "page": page, "pageSize": 200})
            items.extend(res.get("data", []))
            if page >= (res.get("meta") or {}).get("totalPages", 1):
                break
            page += 1
        return items

    def hotels(self) -> list[dict]:
        return self.all_pages("/hotels")

    def rooms(self, hotel_id: str, search: Optional[str] = None) -> list[dict]:
        return self.all_pages(f"/hotels/{hotel_id}/rooms", {"search": search} if search else None)

    def create_room(self, hotel_id: str, number: str) -> dict:
        return self.request("POST", f"/hotels/{hotel_id}/rooms", {"number": number})

    def pending(self) -> list[dict]:
        return self.request("GET", "/pending-devices").get("data", [])

    def claim(self, pending_id: str, hotel_id: str, room_id: str) -> dict:
        return self.request("POST", f"/pending-devices/{pending_id}/claim", {"hotelId": hotel_id, "roomId": room_id})

    def hotel_devices(self, hotel_id: str, search: Optional[str] = None) -> list[dict]:
        """Only this hotel's TVs: other hotels use the same private addresses (192.168.1.x) for other TVs."""
        return self.all_pages("/devices", {"hotelId": hotel_id, "search": search})

    def move_device(self, device_id: str, room_id: str) -> dict:
        return self.request("PATCH", f"/devices/{device_id}", {"roomId": room_id})


# --------------------------------------------------------------------------------------------
# adb
# --------------------------------------------------------------------------------------------


class Adb:
    def __init__(self, path: str):
        self.path = path

    @staticmethod
    def find(explicit: Optional[str] = None) -> "Adb":
        candidates = [explicit] if explicit else []
        candidates.append(shutil.which("adb"))
        home = os.path.expanduser("~")
        candidates += [
            "/opt/homebrew/bin/adb",
            "/usr/local/bin/adb",
            os.path.join(home, "Library/Android/sdk/platform-tools/adb"),
            os.path.join(home, "Android/Sdk/platform-tools/adb"),
            os.path.join(home, "platform-tools", "adb"),
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk", "platform-tools", "adb.exe"),
        ]
        for c in candidates:
            if c and os.path.isfile(c) and os.access(c, os.X_OK):
                return Adb(c)
        if sys.platform == "darwin":
            how = "Install it with:  brew install android-platform-tools"
        elif sys.platform.startswith("win"):
            how = "Download 'SDK Platform-Tools for Windows' from developer.android.com/tools/releases/platform-tools, unzip it, and run this tool with --adb C:\\path\\to\\platform-tools\\adb.exe"
        else:
            how = "Install it with:  sudo apt install adb"
        raise InstallerError(f"adb (Android platform tools) is not installed. {how}")

    def run(self, *args: str, serial: Optional[str] = None, timeout: float = 30) -> tuple[int, str]:
        cmd = [self.path] + (["-s", serial] if serial else []) + list(args)
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            return 124, "timed out"
        return proc.returncode, (proc.stdout + proc.stderr).strip()

    def state(self, serial: str) -> str:
        """'device' when ready, 'unauthorized' while the TV still asks to allow debugging, or 'offline'/''."""
        _, out = self.run("devices")
        for line in out.splitlines():
            parts = line.split()
            if len(parts) >= 2 and parts[0] == serial:
                return parts[1]
        return ""

    def connect(self, ip: str, port: int, wait_for_allow: Callable[[], bool]) -> str:
        serial = f"{ip}:{port}"
        code, out = self.run("connect", serial, timeout=15)
        if code != 0 or not re.search(r"connected to|already connected", out):
            raise InstallerError(
                f"Could not connect to the TV at {serial} ({out or 'no answer'}). On the TV, turn on Developer options, "
                "then 'USB debugging' and 'Network debugging' (or 'ADB over network'), and make sure the laptop is on the same network."
            )
        deadline = time.time() + 60
        asked = False
        while True:
            st = self.state(serial)
            if st == "device":
                return serial
            if st == "unauthorized" and not asked:
                say("  The TV is asking 'Allow USB debugging?'. Pick 'Always allow from this computer' and OK on the TV.")
                asked = True
            if time.time() > deadline:
                if not wait_for_allow():
                    raise InstallerError("The TV did not allow this laptop to connect.")
                deadline = time.time() + 60
            if st in ("offline", ""):
                self.run("connect", serial, timeout=10)
            time.sleep(2)

    def shell(self, serial: str, command: str, timeout: float = 30) -> tuple[int, str]:
        return self.run("shell", command, serial=serial, timeout=timeout)

    def prop(self, serial: str, name: str) -> str:
        return self.shell(serial, f"getprop {name}")[1].strip()

    def current_user(self, serial: str) -> int:
        return parse_current_user(self.shell(serial, "am get-current-user")[1])

    def installed_version(self, serial: str, user: int = 0) -> Optional[int]:
        """The launcher's versionCode for the user on screen, or None when it is not installed for them."""
        code, out = self.shell(serial, f"dumpsys package {PACKAGE}")
        if code != 0 or f"Package [{PACKAGE}]" not in out or not installed_for_user(out, user):
            return None
        return parse_version_code(out)

    def package_present(self, serial: str) -> bool:
        """Installed for any user of the TV."""
        return f"Package [{PACKAGE}]" in self.shell(serial, f"dumpsys package {PACKAGE}")[1]


# --------------------------------------------------------------------------------------------
# Launcher APK from the latest GitHub release
# --------------------------------------------------------------------------------------------


@dataclass
class Apk:
    path: str
    version: str
    version_code: Optional[int]


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read())


def download(url: str, dest: str) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    tmp = dest + ".part"
    with urllib.request.urlopen(req, timeout=120) as res, open(tmp, "wb") as f:
        shutil.copyfileobj(res, f)
    os.replace(tmp, dest)


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def latest_launcher_apk(local_apk: Optional[str] = None) -> Apk:
    if local_apk:
        if not os.path.isfile(local_apk):
            raise InstallerError(f"No APK file at {local_apk}")
        return Apk(local_apk, os.path.basename(local_apk), None)
    try:
        release = fetch_json(f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest")
    except (urllib.error.URLError, ValueError) as e:
        raise InstallerError(f"Could not look up the latest Hotel Launcher release on GitHub ({e}). Use --apk with a downloaded APK instead.") from None
    assets = {a["name"]: a for a in release.get("assets", [])}
    apk_asset = next((a for name, a in assets.items() if name.endswith(".apk")), None)
    if not apk_asset:
        raise InstallerError(f"The latest release ({release.get('tag_name')}) has no launcher APK attached.")
    version = (release.get("tag_name") or "").lstrip("v")
    os.makedirs(CACHE_DIR, exist_ok=True)
    dest = os.path.join(CACHE_DIR, apk_asset["name"])
    expected = (apk_asset.get("digest") or "").removeprefix("sha256:")
    if not (os.path.isfile(dest) and (not expected or sha256_of(dest) == expected)):
        say(f"Downloading Hotel Launcher {version} ...")
        download(apk_asset["browser_download_url"], dest)
        if expected and sha256_of(dest) != expected:
            os.remove(dest)
            raise InstallerError("The downloaded APK is damaged (checksum does not match). Try again.")
    return Apk(dest, version, version_code_from_release_body(release.get("body", "")))


# --------------------------------------------------------------------------------------------
# Network scan
# --------------------------------------------------------------------------------------------


def local_ipv4() -> str:
    """The laptop's address on the network it uses to reach the internet (no packets are sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
    except OSError:
        ip = "127.0.0.1"
    finally:
        s.close()
    if ip.startswith("127."):
        raise InstallerError("This laptop does not seem to be on a network. Connect it to the hotel's Wi-Fi and try again.")
    return ip


def port_open(ip: str, port: int, timeout: float = 0.6) -> bool:
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            return True
    except OSError:
        return False


def scan_for_adb(hosts: list[str], port: int = ADB_PORT) -> list[str]:
    with concurrent.futures.ThreadPoolExecutor(max_workers=128) as pool:
        found = [ip for ip, ok in zip(hosts, pool.map(lambda h: port_open(h, port), hosts)) if ok]
    return sorted(found, key=lambda ip: tuple(int(x) for x in ip.split(".")))


@dataclass
class FoundTv:
    ip: str
    adb: bool = False
    pending: Optional[dict] = None
    device: Optional[dict] = None
    notes: list[str] = field(default_factory=list)

    def describe(self) -> str:
        bits = []
        if self.device:
            where = self.device.get("hotelName") or "no hotel"
            room = self.device.get("roomNumber")
            bits.append(f"already added: {where}" + (f", room {room}" if room else ", no room"))
        elif self.pending:
            model = " ".join(x for x in (self.pending.get("manufacturer"), self.pending.get("model")) if x)
            bits.append(f"waiting to be added ({model or 'TV'}, code {self.pending.get('pairingCode')})")
        if self.adb:
            bits.append("adb on")
        return ", ".join(bits) or "not on the server yet"


def scan(server: Server, hosts: list[str], hotel_id: str) -> list[FoundTv]:
    say(f"Looking for TVs on {len(hosts)} addresses ... (about 10 seconds)")
    tvs: dict[str, FoundTv] = {ip: FoundTv(ip, adb=True) for ip in scan_for_adb(hosts)}
    host_set = set(hosts)
    # TVs that already run Hotel Launcher show up on the server with their address on this network,
    # even when adb is off on them.
    for p in server.pending():
        ip = (p.get("ipAddress") or "").strip()
        if ip in host_set and p.get("online"):
            tv = tvs.setdefault(ip, FoundTv(ip))
            if not tv.pending or (p.get("lastSeenAt") or "") > (tv.pending.get("lastSeenAt") or ""):
                tv.pending = p
    # And this hotel's TVs that were added already, so they can be moved to another room.
    hotel_devices = server.hotel_devices(hotel_id)
    for d in hotel_devices:
        ip = (d.get("ipAddress") or "").strip()
        if ip in host_set:
            tvs.setdefault(ip, FoundTv(ip))
    for ip, tv in tvs.items():
        tv.device = find_device_for_ip(hotel_devices, ip)
    return sorted(tvs.values(), key=lambda t: tuple(int(x) for x in t.ip.split(".")))


# --------------------------------------------------------------------------------------------
# The steps for one TV
# --------------------------------------------------------------------------------------------


class Installer:
    def __init__(self, server: Server, adb_finder: Callable[[], Adb], apk_finder: Callable[[], Apk], hotel: dict, skip_home: bool = False):
        self.server = server
        self._adb_finder = adb_finder
        self._adb: Optional[Adb] = None
        self._apk_finder = apk_finder
        self._apk: Optional[Apk] = None
        self.hotel = hotel
        self.skip_home = skip_home

    @property
    def adb(self) -> Adb:
        if self._adb is None:
            self._adb = self._adb_finder()
        return self._adb

    @property
    def apk(self) -> Apk:
        if self._apk is None:
            self._apk = self._apk_finder()
        return self._apk

    def choose_room(self) -> dict:
        hotel_id = self.hotel["id"]
        while True:
            number = ask(f"Room number for this TV in {self.hotel['name']}")
            if not number:
                continue
            room = find_room(self.server.rooms(hotel_id, number), number)
            if room:
                return room
            if ask_yes(f"There is no room {number} in {self.hotel['name']}. Create it?", default=False):
                return self.server.create_room(hotel_id, number)

    def install_launcher(self, serial: str, user: int = 0) -> None:
        current = self.adb.installed_version(serial, user)
        apk = self.apk
        if current is not None and apk.version_code is not None and current >= apk.version_code:
            say(f"  Hotel Launcher is already installed and up to date (version code {current}).")
            return
        if current is None and self.adb.package_present(serial):
            # Installed for another user of the TV only: make it available to the one on screen too.
            self.adb.shell(serial, f"pm install-existing --user {user} {PACKAGE}")
            current = self.adb.installed_version(serial, user)
            if current is not None and apk.version_code is not None and current >= apk.version_code:
                say(f"  Hotel Launcher is installed and up to date (version code {current}).")
                return
        action = "Updating" if current is not None else "Installing"
        say(f"  {action} Hotel Launcher {apk.version} on the TV ... (up to a minute)")
        code, out = self.adb.run("install", "-r", "-g", apk.path, serial=serial, timeout=300)
        if code != 0 or "Success" not in out:
            if "INSTALL_FAILED_UPDATE_INCOMPATIBLE" in out or "signatures do not match" in out:
                say("  The Hotel Launcher on this TV was signed with a different key (for example a test build).")
                if not ask_yes("  Remove it and install the official one? The TV's launcher settings on the TV are reset", default=True):
                    raise InstallerError("Left the existing launcher on the TV as it was.")
                self.adb.run("uninstall", PACKAGE, serial=serial, timeout=60)
                code, out = self.adb.run("install", "-g", apk.path, serial=serial, timeout=300)
            elif "-g" in out or "Unknown option" in out:
                code, out = self.adb.run("install", "-r", apk.path, serial=serial, timeout=300)
            if code != 0 or "Success" not in out:
                raise InstallerError(f"Android did not install the launcher: {out.splitlines()[-1] if out else 'no answer'}")
        if self.adb.installed_version(serial, user) is None:
            self.adb.shell(serial, f"pm install-existing --user {user} {PACKAGE}")
            if self.adb.installed_version(serial, user) is None:
                raise InstallerError(
                    f"Android installed the launcher but not for the TV's current user ({user}). "
                    "In the TV's settings, check Users or Profiles, or factory-reset the TV and try again."
                )
        say("  Installed.")

    def make_home_screen(self, serial: str, user: int = 0) -> None:
        if self.skip_home:
            return
        _, out = self.adb.shell(serial, f"cmd package set-home-activity --user {user} {HOME_ACTIVITY}")
        if "Success" not in out and out != "":
            _, out = self.adb.shell(serial, f"cmd package set-home-activity {HOME_ACTIVITY}")
        self.adb.shell(serial, f"appops set {PACKAGE} SYSTEM_ALERT_WINDOW allow")
        if "Success" in out or out == "":
            say("  Hotel Launcher is now the TV's home screen.")
        else:
            say("  Could not make Hotel Launcher the home screen by itself. On the TV, choose it under Settings > Apps > Default apps > Home (or Boot app).")

    def start_launcher(self, serial: str, user: int = 0) -> None:
        _, out = self.adb.shell(serial, f"am start -W --user {user} -n {HOME_ACTIVITY}", timeout=30)
        if "Error" in out:
            _, out = self.adb.shell(serial, f"monkey -p {PACKAGE} -c android.intent.category.LEANBACK_LAUNCHER 1", timeout=30)
            if "No activities found" in out or "Error" in out:
                raise InstallerError(f"Could not open Hotel Launcher on the TV: {out.splitlines()[-1] if out else 'no answer'}")
        say("  Opened Hotel Launcher on the TV.")

    def allow_updates(self, serial: str) -> None:
        """Lets the launcher update itself from the web admin, without device owner or a factory reset."""
        # Android 12+ updates: allowed to install apps. Android 11+: keep adb keys allowed even after a week unused.
        self.adb.shell(serial, f"appops set {PACKAGE} REQUEST_INSTALL_PACKAGES allow")
        self.adb.shell(serial, "settings put global adb_allowed_connection_time 0")
        status = broadcast_result(self.adb.shell(serial, ADB_STATUS)[1])
        if status == ADB_ALLOWED:
            say("  This TV already installs launcher updates from the web admin by itself.")
            return
        if status == ADB_UNSUPPORTED:
            say("  This TV is too old (before Android 8) to install updates by itself; update it with this tool.")
            return
        if status not in (ADB_WAITING, ADB_NOT_ALLOWED):
            say("  This launcher version cannot update itself yet. Run this tool again after the next release.")
            return
        self.adb.shell(serial, ALLOW_ADB)
        say("  So the TV can install updates from the web admin by itself, it now asks 'Allow USB debugging?' once more,")
        say("  this time for Hotel Launcher. On the TV, tick 'Always allow from this computer' and choose OK.")
        deadline = time.time() + ALLOW_WAIT_SECONDS
        while time.time() < deadline:
            time.sleep(2)
            status = broadcast_result(self.adb.shell(serial, ADB_STATUS)[1])
            if status == ADB_ALLOWED:
                say("  Allowed: launcher updates from the web admin now install on this TV by themselves.")
                return
            if status != ADB_WAITING:
                break
        say("  The TV did not allow it, so launcher updates from the web admin will wait on this TV (they show 'Needs setup').")
        say("  Run this tool on the TV again to try once more.")

    def wait_for_announcement(self, ip: str, before: dict[str, str], model: Optional[str]) -> Optional[dict]:
        say("  Waiting for the TV to reach the server ...")
        deadline = time.time() + ANNOUNCE_WAIT_SECONDS
        while time.time() < deadline:
            found = find_pending_for_ip(self.server.pending(), ip, before, model)
            if found:
                return found
            time.sleep(3)
        return None

    def ask_for_code(self) -> Optional[dict]:
        """The TV may report a different address (for example behind a second router): find it by its code."""
        code = ask("  Type the code shown on the TV screen (like K7Q-2MX), or press Enter to skip")
        if not code:
            return None
        found = find_pending_for_code(self.server.pending(), code)
        if not found:
            say("  No waiting TV has that code.")
        return found

    def assign(self, tv: FoundTv, room: dict) -> None:
        hotel = self.hotel
        if tv.device:
            if tv.device.get("hotelId") != hotel["id"]:
                raise InstallerError(
                    f"This TV is already added to {tv.device.get('hotelName') or 'another hotel'}. Move it in the web admin (TV fleet) "
                    "or remove it there first, then run this again."
                )
            if tv.device.get("roomId") == room["id"]:
                say(f"  This TV is already in room {room['number']}.")
                return
            self.server.move_device(tv.device["id"], room["id"])
            say(f"  Moved the TV to room {room['number']}.")
            return
        if not tv.pending:
            raise InstallerError("The TV is not waiting to be added.")
        self.server.claim(tv.pending["id"], hotel["id"], room["id"])
        say(f"  Added the TV to {hotel['name']}, room {room['number']}.")

    def set_up(self, ip: str, port: int = ADB_PORT, known: Optional[FoundTv] = None) -> None:
        tv = known or FoundTv(ip)
        if not known:
            tv.device = find_device_for_ip(self.server.hotel_devices(self.hotel["id"], ip), ip)
            tv.pending = find_pending_for_ip(self.server.pending(), ip)
            tv.adb = port_open(ip, port, timeout=2)
        say(f"\nTV at {ip}: {tv.describe()}")
        room = self.choose_room()

        if tv.adb or not (tv.pending or tv.device):
            serial = self.adb.connect(ip, port, wait_for_allow=lambda: ask_yes("  Still waiting for the TV to allow this laptop. Keep waiting?"))
            model = self.adb.prop(serial, "ro.product.model")
            label = " ".join(x for x in (self.adb.prop(serial, "ro.product.manufacturer"), model) if x)
            say(f"  Connected to {label or 'the TV'}.")
            before = pending_snapshot(self.server.pending())
            user = self.adb.current_user(serial)
            self.install_launcher(serial, user)
            self.make_home_screen(serial, user)
            self.start_launcher(serial, user)
            self.allow_updates(serial)
            if not tv.device:
                # Only an announcement heard after the install counts (a waiting TV keeps polling, so it counts too).
                tv.pending = self.wait_for_announcement(ip, before, model)
        if not tv.device and not tv.pending:
            tv.pending = self.ask_for_code()
            if not tv.pending:
                raise InstallerError(
                    "The TV did not show up on the server. Check that the TV has internet access and shows a code on the screen, "
                    "then add it in the web admin under TV fleet > New TVs waiting to be added."
                )
        self.assign(tv, room)
        say(f"  Done. Check a guest in to room {room['number']} and their name shows on this TV.")


# --------------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------------


def sign_in(server: Server, email_arg: Optional[str]) -> None:
    email = email_arg or ask("Web admin email")
    password = getpass.getpass("Password: ")

    def do() -> None:
        server.sign_in(email, password, lambda: ask("Two-step sign-in code from your authenticator app"))

    do()
    server._relogin = do


def choose_hotel(server: Server, wanted: Optional[str]) -> dict:
    hotels = server.hotels()
    if not hotels:
        raise InstallerError("Your account sees no hotels. Create the hotel in the web admin first.")
    if wanted:
        for h in hotels:
            if wanted.lower() in (h["name"].lower(), (h.get("code") or "").lower()):
                return h
        raise InstallerError(f"No hotel called '{wanted}'.")
    if len(hotels) == 1:
        say(f"Hotel: {hotels[0]['name']}")
        return hotels[0]
    for i, h in enumerate(hotels, 1):
        say(f"  {i}. {h['name']}")
    while True:
        choice = ask("Which hotel are you in? Type its number")
        if choice.isdigit() and 1 <= int(choice) <= len(hotels):
            return hotels[int(choice) - 1]


def run_one(installer: Installer, ip: str, port: int = ADB_PORT, known: Optional[FoundTv] = None) -> None:
    try:
        installer.set_up(ip, port, known)
    except (InstallerError, ApiError) as e:
        say(f"  Not done: {e}")


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Add hotel TVs from a laptop on the hotel's network.")
    parser.add_argument("--server", default=os.environ.get("HLE_SERVER", DEFAULT_SERVER), help=f"Server address (default {DEFAULT_SERVER})")
    parser.add_argument("--email", help="Web admin email")
    parser.add_argument("--hotel", help="Hotel name or code, to skip the question")
    parser.add_argument("--ip", action="append", help="Set up the TV at this IP address and stop (can be given more than once)")
    parser.add_argument("--subnet", help="Network to scan, such as 192.168.1.0/24 (default: the laptop's own /24)")
    parser.add_argument("--apk", help="Install this APK file instead of the latest release from GitHub")
    parser.add_argument("--adb", help="Path to adb, when it is not found by itself")
    parser.add_argument("--no-home", action="store_true", help="Do not make Hotel Launcher the TV's home screen")
    args = parser.parse_args(argv)

    say("Hotel Launcher TV installer")
    say(f"Server: {args.server}\n")
    try:
        server = Server(args.server, api_key=os.environ.get("HLE_API_KEY"))
        if not server.api_key:
            sign_in(server, args.email)
        hotel = choose_hotel(server, args.hotel)
        installer = Installer(server, lambda: Adb.find(args.adb), lambda: latest_launcher_apk(args.apk), hotel, skip_home=args.no_home)

        if args.ip:
            for text in args.ip:
                ip, port = parse_tv_address(text)
                run_one(installer, ip, port)
            return 0

        while True:
            say("\nWhat do you want to do?")
            say("  1. Find TVs on this network")
            say("  2. Type a TV's IP address")
            say("  3. Quit")
            choice = ask("Type 1, 2 or 3")
            if choice == "1":
                if args.subnet:
                    net = ipaddress.ip_network(args.subnet, strict=False)
                    if net.num_addresses > 4096:
                        raise InstallerError("That network is too big to scan; use a /24 such as 192.168.1.0/24.")
                    if not net.is_private:
                        raise InstallerError(NOT_LOCAL.format(ip=net))
                    hosts = [str(h) for h in net.hosts()]
                else:
                    me = local_ipv4()
                    say(f"This laptop is {me}.")
                    hosts = subnet_hosts(me)
                tvs = scan(server, hosts, hotel["id"])
                if not tvs:
                    say("No TVs found. On each TV turn on Developer options > Network debugging (ADB over network), or type its IP address instead.")
                    continue
                say(f"\nFound {len(tvs)}:")
                for i, tv in enumerate(tvs, 1):
                    say(f"  {i}. {tv.ip}  {tv.describe()}")
                pick = ask("Type the number of the TV to set up, or press Enter to go back")
                if pick.isdigit() and 1 <= int(pick) <= len(tvs):
                    tv = tvs[int(pick) - 1]
                    run_one(installer, tv.ip, ADB_PORT, tv)
            elif choice == "2":
                text = ask("TV IP address (on the TV: Settings > Network > About)")
                try:
                    ip, port = parse_tv_address(text)
                except ValueError as e:
                    say(f"  {e}")
                    continue
                run_one(installer, ip, port)
            elif choice in ("3", "q", "quit", "exit"):
                return 0
    except KeyboardInterrupt:
        say("\nStopped.")
        return 130
    except (InstallerError, ApiError) as e:
        say(f"\n{e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
