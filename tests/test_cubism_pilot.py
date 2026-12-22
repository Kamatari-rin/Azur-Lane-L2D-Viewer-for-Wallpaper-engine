import json
import tempfile
import struct
import zlib
import unittest
from pathlib import Path
from unittest.mock import patch

import prepare_cubism_pilot as pilot


def tiny_png():
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"\x00\x00\x00\x00\xff")) + chunk(b"IEND", b"")


class CubismPilotTests(unittest.TestCase):
    def make_package(self, root, *, skin_id="11", prefab="sample", physics_version=3, idle=True):
        assets = root / "assets"
        folder = assets / "sample_skin"
        (folder / "textures").mkdir(parents=True)
        (folder / "motions").mkdir()
        (folder / "meta.json").write_text(json.dumps({
            "skinId": skin_id, "shipId": "1", "skinCode": prefab,
        }))
        (folder / ".jp-origin.json").write_text(json.dumps({
            "region": "JP", "skinId": skin_id, "skinCode": prefab,
        }))
        (folder / "sample.moc3").write_bytes(b"MOC3-test")
        (folder / "sample.physics3.json").write_text(json.dumps({"Version": physics_version}))
        (folder / "textures/texture_00.png").write_bytes(tiny_png())
        (folder / "motions/idle.motion3.json").write_text(json.dumps({"Meta": {"Duration": 2}}))
        groups = {"idle": [{"File": "motions/idle.motion3.json"}]} if idle else {
            "main_1": [{"File": "motions/idle.motion3.json"}]}
        model_name = "sample_skin.model3.json"
        (folder / model_name).write_text(json.dumps({
            "Name": prefab,
            "FileReferences": {"Moc": "sample.moc3", "Physics": "sample.physics3.json",
                               "Textures": ["textures/texture_00.png"], "Motions": groups},
        }))
        (assets / "static-skin-catalog.json").write_text(json.dumps({"ships": [{
            "shipId": "1", "skins": [{"skinId": "11", "name": "Test", "animationPrefab": prefab}],
        }]}))
        (assets / "dock-catalog.json").write_text(json.dumps([{
            "shipId": "1", "skinId": "11", "folder": "sample_skin",
        }]))
        return assets

    def test_valid_package_is_repeatable_and_keeps_hashes(self):
        with tempfile.TemporaryDirectory() as temp:
            assets = self.make_package(Path(temp))
            with patch.object(pilot, "PILOT", (("1", "11", "sample", "sample_skin"),)):
                first = pilot.check(assets)
                second = pilot.check(assets)
            self.assertEqual(first, second)
            self.assertEqual(first["ready"], 1)

    def test_wrong_skin_or_missing_motion_is_not_registered(self):
        with tempfile.TemporaryDirectory() as temp:
            assets = self.make_package(Path(temp), skin_id="12")
            with patch.object(pilot, "PILOT", (("1", "11", "sample", "sample_skin"),)):
                result = pilot.check(assets)
            self.assertEqual(result["failed"], 1)
            self.assertIn("skinId", result["failures"][0]["reason"])

    def test_missing_idle_and_unsupported_physics_are_reported(self):
        for options in ({"idle": False}, {"physics_version": 2}):
            with self.subTest(options=options), tempfile.TemporaryDirectory() as temp:
                assets = self.make_package(Path(temp), **options)
                with patch.object(pilot, "PILOT", (("1", "11", "sample", "sample_skin"),)):
                    result = pilot.check(assets)
                self.assertEqual(result["failed"], 1)


if __name__ == "__main__":
    unittest.main()

