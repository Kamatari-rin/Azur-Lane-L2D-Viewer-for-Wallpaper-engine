import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tools import skin_ops


class SkinOpsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.assets = self.root / "assets"

    def put(self, name, data):
        path = self.assets / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data if isinstance(data, bytes) else json.dumps(data).encode())

    def snapshot(self):
        return {p: (p.stat().st_mtime_ns, p.read_bytes()) for p in self.assets.rglob("*") if p.is_file()}

    def run_inspect(self, *ids):
        before = self.snapshot()
        guard = self.root / "offline.cjs"
        guard.write_text("require('node:net').Socket.prototype.connect = global.fetch = () => { throw Error('network'); };")
        with patch.dict(os.environ, NODE_OPTIONS=f'--require="{guard.as_posix()}"'), patch(
                "socket.socket.connect", side_effect=AssertionError), patch(
                "urllib.request.urlopen", side_effect=AssertionError):
            result = skin_ops.inspect(ids, self.root)
        self.assertEqual(self.snapshot(), before)
        return json.loads(json.dumps(result))["items"]

    def test_unknown_and_spine(self):
        self.put("dock-catalog.json", [{"skinId": "11", "shipId": "1", "displayName": "Test", "folder": "spine-painting/test"}])
        unknown, spine = self.run_inspect("12", "11")
        self.assertEqual(unknown["identity"], "unknown")
        self.assertEqual(unknown["jpVoice"]["status"], "cache-absent")
        self.assertEqual(spine["viewer"][0]["package"]["index"]["status"], "not-applicable-spine-package")
        self.assertEqual(spine["static"], [])

    def test_jp_and_inheritance(self):
        self.put("jp-library/voices/11.json", {"detail": {"cue": "cv-1/detail"}})
        self.put("jp-library/voices/12.json", {"login": {"cue2": "alternate"}})
        self.put("static-skin-catalog.json", {"ships": [{"shipId": "1", "skins": [
            {"skinId": "10", "isDefault": True, "voices": [
                {"key": key, "available": True, "audioPath": f"assets/static-skins/audio/{key}.wav"}
                for key in ("detail", "home")]},
            {"skinId": "11", "voices": []}, {"skinId": "12", "voices": []}]}]})
        self.put("static-skins/audio/detail.wav", b"fixture")
        child, alternate = self.run_inspect("11", "12")
        self.assertEqual(child["static"][0]["voices"], [])
        self.assertEqual(child["jpVoice"]["actions"]["detail"]["cue"], "cv-1/detail")
        routes = child["viewer"][0]["effective"]
        self.assertEqual(routes["detail"]["sourceSkinId"], "10")
        self.assertTrue(routes["detail"]["inherited"])
        self.assertEqual(routes["detail"]["file"], "present")
        self.assertEqual(routes["home"]["file"], "missing")
        self.assertEqual(alternate["jpVoice"]["status"], "cue2-only")
        self.assertIsNone(alternate["viewer"][0]["effective"]["login"])

    def test_conflict_and_index_priority(self):
        self.put("jp-library/manifest.json", {"skins": [{"skinId": "11", "shipId": "2"}]})
        self.put("dock-catalog.json", [{"skinId": "11", "shipId": "1", "displayName": "Test", "folder": "test"}])
        self.put("test/voice-index.json", {"detail": "clip"})
        self.put("static-skin-catalog.json", {"ships": [{"shipId": "1", "skins": [
            {"skinId": "11", "voices": [{"key": "detail", "available": True,
                                         "audioPath": "assets/static-skins/audio/detail.wav"}]}]}]})
        self.put("static-skins/audio/detail.wav", b"fixture")
        item, = self.run_inspect("11")
        self.assertEqual(item["identity"], "conflict")
        route = item["viewer"][0]["effective"]["detail"]
        self.assertEqual((route["source"], route["file"]), ("package", "missing"))

    def test_cli_json(self):
        output = subprocess.check_output([sys.executable, skin_ops.__file__, "inspect",
                                          "--skin-id", "999999999999", "--json"])
        self.assertEqual(json.loads(output)["items"][0]["identity"], "unknown")
