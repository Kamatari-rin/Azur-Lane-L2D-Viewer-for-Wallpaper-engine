import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

from tools import skin_ops as ops
from tools import voice_recovery as recovery


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.assets = self.root / "assets"
        self.cache = self.assets / "jp-library/voices/11.json"
        self.cache.parent.mkdir(parents=True)
        self.catalog = self.assets / "static-skin-catalog.json"
        self.original = {"shipId": "1", "skins": [
            {"skinId": "10", "isDefault": True, "voices": []},
            {"skinId": "11", "imagePath": "unchanged", "voices": []}]}
        self.catalog.write_text(json.dumps({"ships": [self.original]}))
        self.row = dict(text="test", cue="cv-1/login", own=False)
        self.cache.write_text(json.dumps({"login": self.row, "home": self.row}))
        self.audio = self.root / recovery.AUDIO / "cv-1/login.wav"
        self.audio.parent.mkdir(parents=True)
        with wave.open(str(self.audio), "wb") as w:
            w.setparams((1, 2, 8000, 0, "NONE", ""))
            w.writeframes(bytes([1, 2]) * 100)

    def call(self, **kwargs):
        return ops.voice_recover(["11"], root=self.root, **kwargs)

    def test_plan_and_apply(self):
        before = {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        plan = self.call()
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()})
        self.assertEqual(len(plan["sources"]), 1)
        result = self.call(apply=True, expected_hash=plan["summary"]["before"])
        self.assertEqual(result["summary"]["actions"], {"reused": 2})
        ship = json.loads(self.catalog.read_bytes())["ships"][0]
        self.assertEqual(ship["skins"][0], self.original["skins"][0])
        self.assertEqual(ship["skins"][1]["imagePath"], "unchanged")
        self.assertFalse(ship["skins"][1]["voices"][0]["own"])
        with patch.object(recovery.banks, "adb_output", side_effect=AssertionError) as adb:
            repeat = self.call(apply=True, adb="unused")
            adb.assert_not_called()
        self.assertEqual(repeat["summary"]["actions"], {"verified": 2})
        self.assertEqual(repeat["summary"]["after"], result["summary"]["after"])
        with self.assertRaises(RuntimeError):
            self.call(apply=True, expected_hash=plan["summary"]["before"])

    def test_alternate(self):
        self.cache.write_text(json.dumps({"home": dict(text="JP", cue="cv-2/a", cue2="cv-1/login")}))
        self.call(apply=True)
        voice = json.loads(self.catalog.read_bytes())["ships"][0]["skins"][1]["voices"][0]
        self.assertEqual((voice["cue"], voice["cueField"], voice["audioCue"]), ("cv-2/a", "cue2", "cv-1/login"))

    def test_invalid_cache_and_missing_bank(self):
        self.cache.write_text('{"login":{"cue":"../bad"}}')
        self.assertFalse(self.call()["sources"])
        self.audio.unlink()
        self.cache.write_text(json.dumps({"home": self.row}))
        result = self.call(apply=True)
        self.assertEqual(result["summary"]["actions"], {"failed": 1})
        self.assertEqual(result["summary"]["before"], result["summary"]["after"])

    def test_duplicate_identity(self):
        self.catalog.write_text(json.dumps({"ships": [self.original, dict(self.original, shipId="2")]}))
        with self.assertRaises(ValueError):
            self.call()
        self.assertEqual(self.call(ship_id="2")["items"][0]["shipId"], "2")

    def test_inheritance_and_no_clobber(self):
        voice = dict(self.row, key="login", available=True, audioPath=recovery.AUDIO + "cv-1/login.wav")
        self.original["skins"][0]["voices"] = [voice]
        self.catalog.write_text(json.dumps({"ships": [self.original]}))
        plan = self.call()
        self.assertTrue(plan["items"][0]["actions"][0]["effective"]["inherited"])
        with self.assertRaises(FileExistsError):
            recovery.install(self.audio, b"different")
        self.call(apply=True)
        self.assertEqual(json.loads(self.catalog.read_bytes())["ships"][0]["skins"][0]["voices"], [voice])

    def test_transaction_rollback(self):
        original = self.catalog.read_bytes()
        save = recovery.static.atomic_write

        def fail_receipt(path, data):
            if path.name == "receipt.json":
                raise OSError("no space")
            save(path, data)

        with patch.object(recovery.static, "atomic_write", side_effect=fail_receipt):
            with self.assertRaises(OSError):
                self.call(apply=True)
        self.assertEqual(original, self.catalog.read_bytes())

    def test_stream_uniqueness_and_decode_failure(self):
        record = {"streamInfo": {"name": "ambiguous", "index": 1}}
        good = {"streamInfo": {"name": "login", "index": 3}}
        rows = b"\n".join(json.dumps(r).encode() for r in (record, record, good))
        bank = self.assets / "alr067/cue/cv-1.b"
        bank.parent.mkdir(parents=True)
        bank.write_bytes(b"fixture")
        expected = dict(size=7, md5=recovery.banks.digest(b"fixture"))
        with patch.object(recovery.banks.subprocess, "check_output", return_value=rows), patch.object(
                recovery.banks, "decode_cue", side_effect=ValueError("invalid PCM")) as decode:
            _, results = recovery.bank_group(self.root, "cv-1",
                ["cv-1/missing", "cv-1/ambiguous", "cv-1/login"], expected, None, None, "test")
        decode.assert_called_once()
        self.assertEqual(results["cv-1/missing"]["error"], "missing-or-ambiguous-stream")
        self.assertEqual(results["cv-1/ambiguous"]["error"], "missing-or-ambiguous-stream")
        self.assertEqual(results["cv-1/login"]["error"], "decode-or-install")

    def test_existing_bank_proof_and_tamper(self):
        proof = self.root / recovery.CACHE / "proof/cv-1/login.json"
        proof.parent.mkdir(parents=True)
        proof.write_text(json.dumps(dict(cue="cv-1/login", sha256=recovery.sha(self.audio.read_bytes()),
                                         source={"kind": "installed-mumu-jp-voice-bank", "bank": "AssetBundles/cue/cv-1.b", "streamIndex": 3})))
        self.assertEqual(self.call(apply=True)["summary"]["actions"], {"reused": 2})
        self.assertEqual(self.call(apply=True)["summary"]["actions"], {"verified": 2})
        self.audio.write_bytes(self.audio.read_bytes()[:-2] + bytes([3, 4]))
        changed = self.call(apply=True)
        self.assertEqual(changed["sources"]["cv-1/login"]["error"], "invalid-local")
        self.assertEqual(changed["summary"]["actions"], {"failed": 2})

    def test_drift_and_untrusted_audit(self):
        audit = {"skins": [dict(shipId="1", skinId="11", classification="no-confirmed-voice-source",
                               voices=[dict(cue="cv-2/ignore")])]}
        self.assertEqual(list(ops.voice_recover(audit=audit, root=self.root)["sources"]), ["cv-1/login"])
        other = self.catalog.read_bytes() + b" "
        def concurrent_edit(*args, **kwargs):
            self.catalog.write_bytes(other)
            return []
        with patch.object(recovery, "resolve_batch", side_effect=concurrent_edit):
            with self.assertRaisesRegex(RuntimeError, "drift"):
                self.call(apply=True)
        self.assertEqual(self.catalog.read_bytes(), other)

    def test_cue2_only_with_no_network(self):
        self.cache.write_text(json.dumps({"login": dict(text="JP", cue2="cv-1/login")}))
        with patch.object(recovery.library, "download", side_effect=AssertionError):
            self.call(apply=True)
            repeat = self.call(apply=True)
        self.assertEqual(repeat["summary"]["actions"], {"verified": 1})
        voice = json.loads(self.catalog.read_bytes())["ships"][0]["skins"][1]["voices"][0]
        self.assertNotIn("cue", voice)
        self.assertEqual(voice["cueField"], "cue2")
