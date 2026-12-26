import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from tools import skin_ops


class VoiceMetadataTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "assets/jp-library/voices/10.json"
        request = patch("prepare_static_skin_mvp.request_bytes")
        self.request = request.start()
        self.addCleanup(request.stop)
        self.data = {"login": {"cue": "cv-1/login", "cue2": "cv-2/login", "own": False, "text": "JP"}}
        self.request.return_value = json.dumps(self.data).encode()

    def lookup(self, **kwargs):
        return skin_ops.voice_metadata("10", root=self.root, **kwargs)

    def test_fill_repeat_and_offline(self):
        result = self.lookup()
        self.assertEqual(result["status"], "fetched")
        self.assertEqual(result["data"], self.data)
        self.assertEqual(json.loads(self.path.read_bytes()), self.data)
        self.request.assert_called_once_with("https://data.nagami.moe/voices/JP/10.json", 2 * 1024 * 1024)
        self.assertEqual(self.lookup()["status"], "cached")
        self.assertEqual(skin_ops.metadata(self.path), result["jpVoice"])
        self.assertIs(result["jpVoice"]["actions"]["login"]["own"], False)
        self.assertEqual(self.request.call_count, 1)

    def test_empty_and_alternate(self):
        self.request.return_value = b'{}'
        self.assertEqual(self.lookup()["jpVoice"]["status"], "no-cues")
        self.request.return_value = b'{"detail":{"cue2":"cv-2/detail","own":true},"_cv":{"default":1}}'
        result = self.lookup(refresh=True)
        self.assertEqual(result["jpVoice"]["status"], "cue2-only")
        self.assertEqual(result["jpVoice"]["actions"]["detail"], {"cue2": "cv-2/detail", "own": True})
        self.assertEqual(self.lookup()["data"], result["data"])

    def test_malformed_and_empty_refresh_preserve_cache(self):
        self.lookup()
        before = self.path.read_bytes()
        for raw in (b'{"a":{"cue":"x","cue":"y"}}', b'{', b'[]', b'{"error":"missing"}', b'{"a":{"cue":"../x"}}',
                    b'{"a":{"cue2":"x/y.wav"}}', b'{"a":{"text":1}}', b'{"a":{"own":1,"cue":"x"}}'):
            with self.subTest(raw=raw):
                self.request.return_value = raw
                self.assertEqual(self.lookup(refresh=True)["status"], "malformed")
                self.assertEqual(self.path.read_bytes(), before)
        self.request.return_value = b'{"home":{"text":"JP"}}'
        refresh = self.lookup(refresh=True)
        self.assertTrue(refresh["preserved"])
        self.assertEqual(refresh["jpVoice"]["status"], "no-cues")
        self.assertEqual(refresh["effectiveCache"]["status"], "cue")
        self.assertEqual(self.path.read_bytes(), before)

    @patch("alr065_prepare_jp.time.sleep")
    def test_transport(self, sleep):
        self.lookup()
        before = self.path.read_bytes()
        for code, status in ((404, "not-found"), (403, "http-error")):
            with HTTPError("url", code, "failure", {}, None) as error:
                self.request.side_effect = error
                self.assertEqual(self.lookup(refresh=True)["status"], status)
        self.request.side_effect = TimeoutError()
        self.assertEqual(self.lookup(refresh=True)["status"], "network-error")
        self.assertEqual(sleep.call_count, 2)
        self.assertEqual(self.path.read_bytes(), before)

    def test_local_failure(self):
        with patch("prepare_static_skin_mvp.atomic_write", side_effect=PermissionError):
            result = self.lookup()
        self.assertEqual(result["status"], "io-error")
        self.assertEqual(result["cacheAfter"], "missing")
        self.assertFalse(self.path.exists())
        with patch("prepare_static_skin_mvp.atomic_write", side_effect=PermissionError):
            batch = skin_ops.metadata_batch(["10"], root=self.root)
        self.assertEqual(batch["summary"]["primary"], 0)
        self.assertEqual(batch["items"][0]["next"], "resolve-lookup")

    def test_validate_entire_batch_before_request(self):
        for bad in ("../10", "1.0", " 1", "", "０"):
            with self.assertRaises(ValueError):
                skin_ops.metadata_batch(["10", bad], root=self.root)
        self.request.assert_not_called()

    def test_audit_pairs_share_request(self):
        base = dict(shipId="1", skinId="10", classification="no-confirmed-voice-source")
        spine = dict(base, shipId="2", classification="spine-package-no-cubism-index-static-unverified")
        path = "assets/static-skins/audio/cv-1/login.wav"
        other = dict(shipId="3", skinId="20", classification="static-fallback-verified",
                     staticFallback={"actions": [dict(cue="cv-1/login", path=path, fileStatus="present")]})
        result = skin_ops.metadata_batch(audit={"skins": [base, base, spine, other]}, root=self.root)
        self.request.assert_called_once()
        self.assertEqual([r["shipId"] for r in result["items"]], ["1", "2"])
        self.assertEqual(result["summary"]["cacheAfter"], 1)
        self.assertEqual(result["summary"]["spineOnly"], 1)
        self.assertEqual(result["summary"]["primary"], 2)
        self.assertEqual(result["summary"]["alternate"], 2)
        self.assertEqual(result["candidates"]["cv-1/login"]["auditFiles"], [path])
        self.assertEqual(len(result["candidates"]["cv-2/login"]["references"]), 2)
