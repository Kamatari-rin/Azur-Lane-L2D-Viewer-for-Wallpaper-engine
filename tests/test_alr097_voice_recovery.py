import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("alr097_voice_recovery", ROOT / "tools" / "recover_local_voice_gaps.py")
RECOVERY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RECOVERY)


class VoiceRecoveryTest(unittest.TestCase):
    def test_installed_bank_manifest_parses_only_cue_bank_rows(self):
        manifest = RECOVERY.load_bank_manifest(
            b"cue/cv-test.b,123,0123456789abcdef0123456789abcdef\n"
            b"cue/cv-test-battle.b,456,fedcba9876543210fedcba9876543210\n"
            b"painting/test,789,0123456789abcdef0123456789abcdef\n"
            b"cue/ignored.b,not-a-size,0123456789abcdef0123456789abcdef\n"
        )
        self.assertEqual(manifest, {
            "cv-test": {"size": 123, "md5": "0123456789abcdef0123456789abcdef"},
            "cv-test-battle": {"size": 456, "md5": "fedcba9876543210fedcba9876543210"},
        })

    def test_missing_available_or_unavailable_voice_rows_dedupe_by_exact_cue(self):
        report = {"skins": [{
            "shipId": "1", "skinId": "10", "staticFallback": {"actions": [
                {"action": "detail", "path": "assets/static-skins/audio/cv-test/detail.ogg", "fileStatus": "missing"},
            ]},
        }, {
            "shipId": "1", "skinId": "11", "staticFallback": {"actions": [
                {"action": "detail", "path": "assets/static-skins/audio/cv-test/detail.ogg", "fileStatus": "missing"},
                {"action": "main_1", "path": "assets/static-skins/audio/cv-test/main_1.ogg", "fileStatus": "missing"},
            ]},
        }]}
        catalog = {"ships": [{"shipId": "1", "skins": [
            {"skinId": "10", "voices": [{"key": "detail", "cue": "cv-test/detail", "audioPath": "assets/static-skins/audio/cv-test/detail.ogg", "available": False}]},
            {"skinId": "11", "voices": [
                {"key": "detail", "cue": "cv-test/detail", "audioPath": "assets/static-skins/audio/cv-test/detail.ogg", "available": False},
                {"key": "main_1", "cue": "cv-test/main_1", "audioPath": "assets/static-skins/audio/cv-test/main_1.ogg", "available": True},
            ]},
        ]}]}
        cues = RECOVERY.indexed_missing_cues(report, catalog)
        self.assertEqual([item["cue"] for item in cues], ["cv-test/detail", "cv-test/main_1"])
        detail = cues[0]
        self.assertEqual(detail["references"], [
            {"shipId": "1", "skinId": "10", "action": "detail"},
            {"shipId": "1", "skinId": "11", "action": "detail"},
        ])


if __name__ == "__main__":
    unittest.main()
