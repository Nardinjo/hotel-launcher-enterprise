"""
Tests for the TV installer. Run: python3 -m unittest discover -s tools/tv-installer

The end-to-end test needs a running API (npm run test-server -w @hle/backend) at $HLE_TEST_SERVER;
without it, it is skipped.
"""

import builtins
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.request
from contextlib import redirect_stdout
from unittest import mock

_spec = importlib.util.spec_from_file_location("installer", os.path.join(os.path.dirname(__file__), "hle-tv-installer.py"))
installer = importlib.util.module_from_spec(_spec)
sys.modules["installer"] = installer
_spec.loader.exec_module(installer)


class AddressTests(unittest.TestCase):
    def test_parse_tv_address(self):
        self.assertEqual(installer.parse_tv_address(" 192.168.1.101 "), ("192.168.1.101", 5555))
        self.assertEqual(installer.parse_tv_address("10.0.0.7:5556"), ("10.0.0.7", 5556))
        for bad in ("", "tv.local", "192.168.1", "192.168.1.300", "192.168.1.5:abc", "192.168.1.5:70000"):
            with self.assertRaises(ValueError, msg=bad):
                installer.parse_tv_address(bad)

    def test_subnet_hosts_skips_the_laptop(self):
        hosts = installer.subnet_hosts("192.168.1.23")
        self.assertEqual(len(hosts), 253)
        self.assertNotIn("192.168.1.23", hosts)
        self.assertEqual(hosts[0], "192.168.1.1")
        self.assertEqual(hosts[-1], "192.168.1.254")

    def test_subnet_too_big(self):
        with self.assertRaises(installer.InstallerError):
            installer.subnet_hosts("10.0.0.5", 8)


class VersionTests(unittest.TestCase):
    def test_parse_version_code(self):
        out = "Packages:\n  Package [com.hle.launcher] (abc):\n    versionCode=1010099 minSdk=24 targetSdk=35\n"
        self.assertEqual(installer.parse_version_code(out), 1010099)
        self.assertIsNone(installer.parse_version_code("Unable to find package"))

    def test_release_body(self):
        body = "Launcher: `hotel-launcher-1.1.0.apk` (version code 1010099). Upload it"
        self.assertEqual(installer.version_code_from_release_body(body), 1010099)
        self.assertIsNone(installer.version_code_from_release_body(""))


class UserTests(unittest.TestCase):
    dumpsys = """Package [com.hle.launcher] (x):
    versionCode=1010299 minSdk=24
    User 0: ceDataInode=0 installed=false hidden=false enabled=0
    User 10: ceDataInode=0 installed=true hidden=false enabled=0
"""

    def test_installed_for_user(self):
        self.assertFalse(installer.installed_for_user(self.dumpsys, 0))
        self.assertTrue(installer.installed_for_user(self.dumpsys, 10))
        self.assertTrue(installer.installed_for_user("Package [x]\n  versionCode=5", 0))
        self.assertFalse(installer.installed_for_user("", 0))

    def test_current_user(self):
        self.assertEqual(installer.parse_current_user("10\n"), 10)
        self.assertEqual(installer.parse_current_user("0"), 0)
        self.assertEqual(installer.parse_current_user("Error: unknown command"), 0)


class MatchingTests(unittest.TestCase):
    pending = [
        {"id": "a", "ipAddress": "192.168.1.101", "pairingCode": "K7Q-2MX", "firstSeenAt": "2026-11-29T10:00:00Z", "lastSeenAt": "2026-11-29T10:05:00Z"},
        {"id": "b", "ipAddress": "192.168.1.101", "pairingCode": "ABC-DEF", "firstSeenAt": "2026-11-29T10:04:00Z", "lastSeenAt": "2026-11-29T10:04:30Z"},
        {"id": "c", "ipAddress": "192.168.1.10", "pairingCode": "XYZ-234", "firstSeenAt": "2026-11-29T09:00:00Z", "lastSeenAt": "2026-11-29T10:05:00Z"},
    ]

    def test_newest_announcement_wins(self):
        self.assertEqual(installer.find_pending_for_ip(self.pending, "192.168.1.101")["id"], "b")
        self.assertEqual(installer.find_pending_for_ip(self.pending, "192.168.1.10")["id"], "c")
        self.assertIsNone(installer.find_pending_for_ip(self.pending, "192.168.1.1"))

    def test_only_fresh_announcements_after_install(self):
        before = installer.pending_snapshot(self.pending)
        self.assertIsNone(installer.find_pending_for_ip(self.pending, "192.168.1.101", before))
        later = self.pending + [{"id": "d", "ipAddress": "192.168.1.101", "firstSeenAt": "2026-11-29T10:06:00Z", "lastSeenAt": "2026-11-29T10:06:00Z"}]
        self.assertEqual(installer.find_pending_for_ip(later, "192.168.1.101", before)["id"], "d")
        polled = [dict(p, lastSeenAt="2026-11-29T10:07:00Z") if p["id"] == "a" else p for p in self.pending]
        self.assertEqual(installer.find_pending_for_ip(polled, "192.168.1.101", before)["id"], "a")

    def test_code_ignores_case_and_dash(self):
        self.assertEqual(installer.find_pending_for_code(self.pending, "k7q2mx")["id"], "a")
        self.assertIsNone(installer.find_pending_for_code(self.pending, "nope"))
        self.assertIsNone(installer.find_pending_for_code(self.pending, ""))

    def test_device_ip_is_exact(self):
        devices = [{"id": "x", "ipAddress": "192.168.1.101"}, {"id": "y", "ipAddress": "192.168.1.10"}]
        self.assertEqual(installer.find_device_for_ip(devices, "192.168.1.10")["id"], "y")
        self.assertIsNone(installer.find_device_for_ip(devices, "192.168.1.1"))

    def test_refuses_internet_addresses(self):
        # Run on a server, the tool must not scan or touch strangers' devices.
        with self.assertRaises(ValueError):
            installer.parse_tv_address("77.216.148.197")
        with self.assertRaises(installer.InstallerError):
            installer.subnet_hosts("77.216.148.26")
        self.assertEqual(installer.parse_tv_address("10.0.0.7"), ("10.0.0.7", 5555))
        self.assertEqual(installer.parse_tv_address("172.20.1.5:5555"), ("172.20.1.5", 5555))

    def test_broadcast_result(self):
        self.assertEqual(installer.broadcast_result("Broadcasting: Intent { act=x }\nBroadcast completed: result=10"), 10)
        self.assertEqual(installer.broadcast_result("Broadcast completed: result=0"), 0)
        self.assertIsNone(installer.broadcast_result("error: closed"))

    def test_room_by_number(self):
        rooms = [{"id": "r1", "number": "101"}, {"id": "r2", "number": "1010"}]
        self.assertEqual(installer.find_room(rooms, " 101 ")["id"], "r1")
        self.assertIsNone(installer.find_room(rooms, "10"))


TEST_SERVER = os.environ.get("HLE_TEST_SERVER")
ADMIN = {"email": "admin@hotel.test", "password": "Test-Admin-Password-2026"}


def api(method, path, body=None, token=None):
    req = urllib.request.Request(TEST_SERVER + "/api/v1" + path, data=json.dumps(body).encode() if body is not None else None, method=method)
    req.add_header("content-type", "application/json")
    if token:
        req.add_header("authorization", f"Bearer {token}")
    with urllib.request.urlopen(req) as res:
        raw = res.read()
        return json.loads(raw) if raw else None


@unittest.skipUnless(TEST_SERVER, "set HLE_TEST_SERVER to a running test server")
class EndToEndTests(unittest.TestCase):
    def setUp(self):
        self.token = api("POST", "/auth/login", ADMIN)["accessToken"]
        code = "E2E" + os.urandom(3).hex().upper()
        self.hotel = api("POST", "/hotels", {"code": code, "name": f"Installer Hotel {code}", "timezone": "Europe/Tirane"}, self.token)
        self.room = api("POST", f"/hotels/{self.hotel['id']}/rooms", {"number": "101"}, self.token)
        self.dir = tempfile.mkdtemp()
        self.apk = os.path.join(self.dir, "hotel-launcher.apk")
        with open(self.apk, "w") as f:
            f.write("not really an apk")
        self.env = mock.patch.dict(os.environ, {"FAKE_ADB_DIR": self.dir, "HLE_SERVER": TEST_SERVER})
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def run_installer(self, answers, *args):
        answers = iter(answers)
        out = io.StringIO()
        argv = ["--server", TEST_SERVER, "--email", ADMIN["email"], "--hotel", self.hotel["code"], "--adb", os.path.join(os.path.dirname(__file__), "testdata", "fake-adb"), "--apk", self.apk, *args]
        with mock.patch.object(installer.getpass, "getpass", return_value=ADMIN["password"]), mock.patch.object(builtins, "input", lambda _p="": next(answers)), redirect_stdout(out):
            code = installer.main(argv)
        return code, out.getvalue()

    def devices(self):
        return api("GET", f"/devices?hotelId={self.hotel['id']}", token=self.token)["data"]

    def test_install_by_ip_adds_the_tv_to_the_room_then_moves_it(self):
        code, out = self.run_installer(["101"], "--ip", "192.0.2.50")
        self.assertEqual(code, 0, out)
        self.assertIn("Allow USB debugging", out)
        self.assertIn("Added the TV to", out)
        [device] = self.devices()
        self.assertEqual(device["roomId"], self.room["id"])
        self.assertEqual(device["ipAddress"], "192.0.2.50")
        with open(os.path.join(self.dir, "calls.log")) as f:
            calls = f.read()
        self.assertIn("install -r -g", calls)
        self.assertIn("set-home-activity --user 0 com.hle.launcher/.launcher.LauncherActivity", calls)
        # The launcher's own adb key is allowed, so later updates install from the web admin.
        self.assertIn("ALLOW_LOCAL_ADB", calls)
        self.assertIn("appops set com.hle.launcher REQUEST_INSTALL_PACKAGES allow", calls)
        self.assertIn("launcher updates from the web admin now install on this TV by themselves", out)

        # The same TV again, to a room that does not exist yet: it is created and the TV moves.
        code, out = self.run_installer(["102", "y"], "--ip", "192.0.2.50")
        self.assertEqual(code, 0, out)
        # adb is off on the simulated TV's address, so an added TV is only moved: nothing is installed again.
        self.assertNotIn("Installing", out)
        self.assertIn("Moved the TV to room 102", out)
        [device] = self.devices()
        self.assertEqual(device["roomNumber"], "102")

    def test_launcher_installed_only_for_another_user_is_made_available_and_opened(self):
        with mock.patch.dict(os.environ, {"FAKE_TV_OTHER_USER": "1"}):
            code, out = self.run_installer(["101"], "--ip", "192.0.2.50")
        self.assertEqual(code, 0, out)
        self.assertIn("Updating Hotel Launcher", out)
        self.assertIn("Opened Hotel Launcher on the TV", out)
        self.assertIn("Added the TV to", out)
        with open(os.path.join(self.dir, "calls.log")) as f:
            calls = f.read()
        self.assertIn("pm install-existing --user 0 com.hle.launcher", calls)
        self.assertIn("am start -W --user 0", calls)

    def test_scan_lists_a_waiting_tv_without_adb_and_adds_it(self):
        api("POST", "/device/pairing", {"hardwareId": "android-scan" + os.urandom(4).hex(), "model": "TV2", "ipAddress": "192.0.2.51"})
        code, out = self.run_installer(["1", "1", "101", "3"], "--subnet", "192.0.2.48/29")
        self.assertEqual(code, 0, out)
        self.assertIn("192.0.2.51  waiting to be added (TV2", out)
        self.assertIn("Added the TV to", out)
        [device] = self.devices()
        self.assertEqual(device["roomId"], self.room["id"])


if __name__ == "__main__":
    unittest.main()
