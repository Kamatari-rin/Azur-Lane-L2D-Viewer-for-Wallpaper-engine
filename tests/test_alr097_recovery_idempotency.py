import hashlib
import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("alr097_voice_recovery", ROOT / "tools" / "recover_local_voice_gaps.py")
RECOVERY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RECOVERY)


class RecoveryIdempotencyTest(unittest.TestCase):
    def test_cumulative_counts_are_stable_on_repeat(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            audio = root / "assets" / "static-skins" / "audio" / "cv-test" / "detail.wav"
            audio.parent.mkdir(parents=True)
            audio.write_bytes(b"fixture-wav")
            manifest = {
                "bankOperations": [{"bank": "cv-test", "status": "matched"}],
                "outputs": [{"cue": "cv-test/detail", "path": "assets/static-skins/audio/cv-test/detail.wav", "sha256": hashlib.sha256(audio.read_bytes()).hexdigest()}],
            }
            catalog = {"ships": [{"shipId": "1", "skins": [{"skinId": "10", "voices": [{"recoverySource": {"kind": "installed-mumu-jp-voice-bank"}}]}]}]}
            expected = {"verifiedBanks": 1, "recoveredUniqueCues": 1, "verifiedExistingOutputs": 1, "updatedCatalogVoiceRecords": 1}
            self.assertEqual(RECOVERY.cumulative_recovery_counts(manifest, catalog, root), expected)
            self.assertEqual(RECOVERY.cumulative_recovery_counts(manifest, catalog, root), expected)


if __name__ == "__main__":
    unittest.main()
