import json
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Thread
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

from run_local import ROOT, create_server
from user_profile import ProfileConflict, ProfileStore, UnknownVersion, read_json


class ProfileTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.store = ProfileStore(Path(directory.name))
        self.start = self.store.snapshot()["profile"]["revision"]

    def test_import_only_fills_gaps_and_keeps_tombstones(self):
        self.store.update(self.start, {"voiceVolume": "0", "dockPortrait_20210": None})
        revision = self.store.snapshot()["profile"]["revision"]
        legacy = {"voiceVolume": "0.8", "dockPortrait_20210": "202102", "viewerDefaultSkin_900457": "900457",
                  "dualFormMode_50301_503012": "spine", "manualQaReports": "not-json", "foreignKey": "x"}
        result = self.store.update(revision, legacy, "import")
        self.assertEqual(result["skipped"], 4)
        profile = result["profile"]
        self.assertEqual(profile["preferences"], {"voiceVolume": "0", "dockPortrait_20210": None,
                         "viewerDefaultSkin_900457": "900457", "dualFormMode_50301_503012": "spine"})
        self.assertEqual(self.store.update(profile["revision"], legacy, "import")["profile"], profile)
        self.assertEqual(read_json(self.store.backup)["revision"], revision)
        reset = self.store.update(profile["revision"], {}, "reset")["profile"]
        self.assertEqual(self.store.update(reset["revision"], legacy, "import")["profile"], reset)

    def test_conflicting_store_and_invalid_values(self):
        other = ProfileStore(self.store.directory)
        self.store.update(self.start, {"dockDensity": "large"})
        with self.assertRaises(ProfileConflict):
            other.update(self.start, {"dockDensity": "compact"})
        current = other.snapshot()["profile"]
        for entry in [{"voiceVolume": "inf"}, {"dockDensity": "small"}, {"path": "C:/bad"}]:
            with self.assertRaises(ValueError):
                other.update(current["revision"], entry)
        self.assertEqual(other.snapshot()["profile"], current)

    def test_validated_window_layout_uses_profile_transaction(self):
        layout = {"version": 1, "width": 1150, "height": 750, "state": "fullscreen"}
        valid = json.dumps(layout)
        saved = self.store.update(self.start, {"desktopWindow": valid})["profile"]
        for invalid in ({"height": 2}, {"width": 1150.5}, {"state": "minimized"}, {"version": True}):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.store.update(saved["revision"], {"desktopWindow": json.dumps({**layout, **invalid})})
        self.assertEqual(self.store.snapshot()["profile"]["preferences"]["desktopWindow"], valid)

    def test_skin_transform_validation_and_independent_reset(self):
        static = "skinTransform_aljp_50301_503011_static"
        spine = "skinTransform_aljp_50301_503011_spine"
        valid = '{"version":1,"x":-2,"y":2,"scale":0.1}'
        current = self.store.update(self.start, {static: valid, spine: valid})["profile"]
        for invalid in (
            '[]', '{"version":2,"x":0,"y":0,"scale":1}', '{"version":1,"x":0,"y":0,"scale":-1}',
            '{"version":1,"x":0,"y":1e999,"scale":1}', '{"version":1,"x":NaN,"y":0,"scale":1}',
            '{"version":1,"x":0,"y":0,"scale":true}', '{"version":1,"x":0,"y":0,"scale":"1"}',
            '{"version":1,"x":0,"y":0,"scale":5.01}', '{"version":1,"x":0,"y":0,"scale":1,"extra":0}',
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                self.store.update(current["revision"], {spine: invalid})
        self.assertEqual(self.store.snapshot()["profile"], current)
        reset = self.store.update(current["revision"], {static: None})["profile"]
        self.assertEqual(reset["preferences"], {static: None, spine: valid})

    def test_process_interruption_before_primary_replace(self):
        previous = self.store.update(self.start, {"backgroundX": "-12.5"})["profile"]
        child = """
import os, sys
from pathlib import Path
from unittest.mock import patch
from user_profile import ProfileStore
store = ProfileStore(Path(sys.argv[1]))
original = os.replace
def interrupt(src, dst):
    if dst == store.path:
        os._exit(47)
    original(src, dst)
with patch('user_profile.os.replace', side_effect=interrupt):
    store.update(sys.argv[2], {'backgroundX': '999'})
"""
        result = subprocess.run([sys.executable, "-c", child, str(self.store.directory),
                                 previous["revision"]], cwd=ROOT, timeout=15)
        self.assertEqual(result.returncode, 47)
        self.assertEqual(self.store.snapshot()["profile"], previous)
        self.store.update(previous["revision"], {"backgroundX": "21"})

    def test_recovery_and_exact_transfer(self):
        first = self.store.update(self.start, {"dockDensity": "large"})["profile"]
        second = self.store.update(first["revision"], {"dockDensity": "medium"})["profile"]
        self.store.path.write_bytes(b"partial")
        result = self.store.snapshot()
        self.assertTrue(result["recovered"])
        self.assertEqual(result["profile"]["preferences"], first["preferences"])
        self.assertTrue(result["profile"]["legacyImportBlocked"])
        self.assertEqual(next(self.store.directory.glob("profile.damaged-*")).read_bytes(), b"partial")
        with self.assertRaises(ProfileConflict):
            self.store.update(second["revision"], {})
        target = ProfileStore(self.store.directory / "another-directory")
        target.restore(self.store.path)
        self.assertEqual(target.snapshot()["profile"]["preferences"], first["preferences"])
        self.assertTrue(target.snapshot()["profile"]["legacyImportBlocked"])

    def test_future_version_never_replaced_on_read_or_restore(self):
        self.store.update(self.start, {"dockDensity": "large"})
        backup = self.store.snapshot()["profile"]
        export = self.store.directory / "export.json"
        export.write_text(json.dumps(backup), encoding="utf-8")
        self.store.path.write_text('{"schemaVersion":2}', encoding="utf-8")
        with self.assertRaises(UnknownVersion):
            self.store.snapshot()
        with self.assertRaises(UnknownVersion):
            self.store.restore(export)
        self.assertEqual(read_json(self.store.path), {"schemaVersion": 2})

    def test_api_checks_origin_and_credential_and_never_uses_client_path(self):
        server = create_server(self.store.directory)
        thread = Thread(target=server.serve_forever)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        origin = f"http://127.0.0.1:{server.server_port}"

        def post(body, credential="open", headers=None, path="/api/viewer-profile"):
            request = Request(origin + path, json.dumps(body).encode(), {
                "Origin": origin, "Content-Type": "application/json",
                "X-Viewer-Profile": credential,
            } | (headers or {}))
            try:
                with urlopen(request, timeout=8) as response:
                    self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))
                    return response.status, json.load(response)
            except HTTPError as error:
                with error:
                    return error.code, {}

        for fields in [{"Origin": "null"}, {"Origin": "https://example.test"},
                       {"Host": "example.test"}, {"Content-Type": "text/plain"}]:
            self.assertEqual(post({"operation": "open"}, headers=fields)[0], 403)
        self.assertEqual(post({"operation": "open"}, credential="")[0], 403)
        self.assertEqual(post({"operation": "open"}, path="/profile.json")[0], 404)
        status, opened = post({"operation": "open"})
        self.assertEqual(status, 200)
        save = {"operation": "save", "revision": self.start, "preferences": {"voiceVolume": "0"},
                "requestId": "1" * 32}
        self.assertEqual(post(save)[0], 400)
        self.assertEqual(post(save | {"path": str(self.store.path)}, opened["token"])[0], 400)
        status, committed = post(save, opened["token"])
        self.assertEqual(status, 200)
        self.assertEqual(post(save, opened["token"]), (200, committed))
        self.assertEqual(post(save | {"preferences": {"voiceVolume": "1"}}, opened["token"])[0], 409)
        with self.assertRaises(HTTPError) as error:
            urlopen(origin + "/api/viewer-profile", timeout=8)
        error.exception.close()
        self.assertEqual(error.exception.code, 404)

    def test_receipt_survives_restart_but_never_rebases_over_another_write(self):
        request = {"expected": self.start, "values": {"dockDensity": "large", "bad": "x"},
                   "operation": "import", "request_id": "1" * 32}
        delivered = self.store.update(**request)
        backup = ProfileStore(self.store.directory)
        self.assertEqual(backup.update(**request), delivered)
        self.assertEqual(delivered["skipped"], 1)
        current = delivered["profile"]["revision"]
        second = backup.update(current, {"voiceVolume": "0"}, request_id="2" * 32)
        with self.assertRaises(ProfileConflict):
            self.store.update(**request)
        self.assertEqual(self.store.snapshot()["profile"], second["profile"])

    def test_recovery_invalidates_previous_write_receipt(self):
        one = self.store.update(self.start, {"voiceVolume": "0"}, request_id="1" * 32)["profile"]
        self.store.update(one["revision"], {"voiceVolume": "1"}, request_id="2" * 32)
        self.store.path.write_bytes(b"partial")
        restored = self.store.snapshot()["profile"]
        self.assertNotIn("lastWrite", restored)
        self.assertTrue(restored["legacyImportBlocked"])
        with self.assertRaises(ProfileConflict):
            self.store.update(self.start, {"voiceVolume": "0"}, request_id="1" * 32)

    def test_profile_survives_relocated_installation(self):
        dock_state = json.dumps({
            "version": 1, "text": "META", "sort": "id", "descending": True, "panelOpen": True,
            "filters": {"category": ["META"]}, "anchor": {"shipId": "970101", "offset": -9},
        })
        revision = self.store.update(self.start, {"voiceVolume": "0.37", "dockState": dock_state})["profile"]["revision"]
        with tempfile.TemporaryDirectory() as install, patch("run_local.ROOT", Path(install)):
            (Path(install) / "index.html").write_text("Relocated installation", encoding="utf-8")
            with create_server(self.store.directory) as server:
                thread = Thread(target=server.serve_forever)
                thread.start()
                try:
                    origin = f"http://127.0.0.1:{server.server_port}"
                    with urlopen(origin, timeout=5) as response:
                        self.assertEqual(response.read(), b"Relocated installation")
                    request = Request(origin + "/api/viewer-profile", b'{"operation":"open"}', {
                        "Origin": origin, "Content-Type": "application/json", "X-Viewer-Profile": "open",
                    })
                    with urlopen(request, timeout=5) as response:
                        profile = json.load(response)["profile"]
                    self.assertEqual(profile["revision"], revision)
                    self.assertEqual(profile["preferences"]["voiceVolume"], "0.37")
                    self.assertEqual(profile["preferences"]["dockState"], dock_state)
                finally:
                    server.shutdown()
                    thread.join()

    def test_dock_state_schema_accepts_obsolete_selectors_and_rejects_malformed_values(self):
        state = {"version": 1, "text": "META", "sort": "retired", "descending": True, "panelOpen": False,
                 "filters": {"obsolete": ["obsolete"]}, "anchor": {"shipId": "970101", "offset": -9}}
        written = self.store.update(self.start, {"dockState": json.dumps(state)})["profile"]
        for invalid in [{"text": "x" * 257}, {"panelOpen": "false"}, {"filters": {"rarity": [3]}},
                        {"anchor": {"shipId": "../card", "offset": 1}}, {"version": 2}]:
            with self.assertRaises(ValueError):
                self.store.update(written["revision"], {"dockState": json.dumps(state | invalid)})
        self.assertEqual(self.store.snapshot()["profile"], written)
