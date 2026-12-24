import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

from tools import import_jp_static_incremental as importer


def png_bytes(width=2, height=2):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    raw = b"\0" + b"\xff\x00\x00\xff" * width
    raw *= height
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


class IncrementalStaticImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.plan = self.root / "plan.json"
        self.catalog = self.root / "catalog.json"
        self.dock = self.root / "dock.json"
        self.receipt = self.root / "receipt.json"
        self.plan.write_text(json.dumps({
            "status": "ready",
            "source": {"revision": "a" * 40},
            "changes": {"newSkins": [
                {"id": 101, "ship_group": 10, "name": "New", "painting": "new_paint", "skin_type": 0, "spine_use_live2d": 0},
                {"id": 102, "ship_group": 10, "name": "Other", "painting": "other_paint", "skin_type": 0, "spine_use_live2d": 0},
                {"id": 103, "ship_group": 11, "name": "Dynamic", "painting": "dynamic", "skin_type": 2, "spine_use_live2d": 0},
                {"id": 105, "ship_group": 12, "name": "Skin name must not become ship name", "painting": "new_group", "skin_type": 0, "spine_use_live2d": 0},
            ], "changedSkins": []},
        }), encoding="utf-8")
        self.dock.write_text(json.dumps({"ships": [
            {"groupId": 10, "name": "Dock ship"},
            {"groupId": 12, "name": "Confirmed Dock ship"},
        ]}), encoding="utf-8")
        self.catalog.write_text(json.dumps({"schemaVersion": 1, "ships": [{
            "shipId": "10", "name": "Ship", "skins": [{
                "skinId": "100", "kind": "live2d", "voices": [{"cue": "restored.wav"}],
                "animationPrefab": "spine-model", "metadataStatus": "recovered",
            }]
        }]}), encoding="utf-8")
        self.patch_root = patch.object(importer, "ROOT", self.root)
        self.patch_root.start()

    def tearDown(self):
        self.patch_root.stop()
        self.temp.cleanup()

    def test_dry_run_is_default_and_does_not_download_or_write(self):
        with patch.object(importer, "request_bytes", side_effect=AssertionError("dry-run downloaded")):
            result = importer.import_selected(("101",), plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["status"], "dry-run")
        self.assertFalse((self.root / "assets/static-skins/images/new_paint.png").exists())
        self.assertFalse(self.receipt.exists())

    def test_apply_skips_valid_image_on_repeat_and_preserves_metadata(self):
        image = png_bytes()
        with patch.object(importer, "request_bytes", return_value=image) as request:
            first = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                             dock_metadata_path=self.dock, receipt_path=self.receipt)
            second = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        request.assert_called_once()
        self.assertEqual(first["downloadedCount"], 1)
        self.assertEqual(second["reusedCount"], 1)
        receipt = json.loads(self.receipt.read_text(encoding="utf-8"))
        self.assertEqual(receipt["records"][0]["preparedResourcePath"], "assets/static-skins/images/new_paint.png")
        catalog = json.loads(self.catalog.read_text(encoding="utf-8"))
        skin = next(x for s in catalog["ships"] for x in s["skins"] if x["skinId"] == "101")
        self.assertTrue(skin["imageAvailable"])
        old = next(x for s in catalog["ships"] for x in s["skins"] if x["skinId"] == "100")
        self.assertEqual(old["kind"], "live2d")
        self.assertEqual(old["voices"], [{"cue": "restored.wav"}])
        self.assertEqual(old["animationPrefab"], "spine-model")
        self.assertEqual(old["metadataStatus"], "recovered")
        ship = next(row for row in catalog["ships"] if row["shipId"] == "10")
        self.assertEqual(ship["name"], "Ship")

    def test_network_error_and_corrupt_image_leave_catalog_untouched(self):
        before = self.catalog.read_bytes()
        with patch.object(importer, "request_bytes", side_effect=OSError("offline")):
            with self.assertRaisesRegex(RuntimeError, "download failed"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(self.catalog.read_bytes(), before)
        with patch.object(importer, "request_bytes", return_value=b"broken"):
            with self.assertRaisesRegex(RuntimeError, "valid PNG"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(self.catalog.read_bytes(), before)

    def test_invalid_painting_cannot_escape_image_directory(self):
        for painting in ("../outside", "nested/name", "nested\\name", "bad space", "bad?.png"):
            plan = {"status": "ready", "changes": {"newSkins": [{
                "id": 106, "ship_group": 10, "painting": painting, "skin_type": 0,
                "spine_use_live2d": 0}], "changedSkins": []}}
            self.plan.write_text(json.dumps(plan), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "painting"):
                importer.import_selected(("106",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
            self.assertFalse((self.root / "outside.png").exists())

    def test_write_catalog_and_receipt_failures_restore_previous_state(self):
        image = png_bytes()
        catalog_before = self.catalog.read_bytes()

        def write_then_fail(path, data):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            raise OSError("png disk full")

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "write_bytes_atomic", side_effect=write_then_fail
        ):
            with self.assertRaisesRegex(OSError, "png disk full"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(self.catalog.read_bytes(), catalog_before)
        self.assertFalse((self.root / "assets/static-skins/images/new_paint.png").exists())
        self.assertFalse(self.receipt.exists())

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "atomic_json_write", side_effect=OSError("catalog disk full")
        ):
            with self.assertRaisesRegex(OSError, "catalog disk full"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(self.catalog.read_bytes(), catalog_before)
        self.assertFalse((self.root / "assets/static-skins/images/new_paint.png").exists())

        real_json_write = importer.atomic_json_write

        def fail_receipt(path, payload):
            if path == self.receipt:
                raise OSError("receipt disk full")
            return real_json_write(path, payload)

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "atomic_json_write", side_effect=fail_receipt
        ):
            with self.assertRaisesRegex(OSError, "receipt disk full"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(self.catalog.read_bytes(), catalog_before)
        self.assertFalse((self.root / "assets/static-skins/images/new_paint.png").exists())

    def test_receipt_accumulates_multiple_successful_batches(self):
        image = png_bytes()
        with patch.object(importer, "request_bytes", return_value=image):
            importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)
            result = importer.import_selected(("102",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual({record["skinId"] for record in result["records"]}, {"101", "102"})
        self.assertEqual(len(result["batches"]), 2)
        self.assertEqual(result["downloadedCount"], 2)

    def test_new_ship_group_uses_confirmed_dock_name(self):
        with patch.object(importer, "request_bytes", return_value=png_bytes()):
            importer.import_selected(("105",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)
        catalog = json.loads(self.catalog.read_text(encoding="utf-8"))
        ship = next(row for row in catalog["ships"] if row["shipId"] == "12")
        self.assertEqual(ship["name"], "Confirmed Dock ship")

    def test_rejects_dynamic_and_unconfirmed_dock_ship(self):
        with self.assertRaisesRegex(ValueError, "dynamic"):
            importer.import_selected(("103",), plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.plan.write_text(json.dumps({"status": "ready", "changes": {"newSkins": [
            {"id": 104, "ship_group": 99, "painting": "unconfirmed", "skin_type": 0, "spine_use_live2d": 0}], "changedSkins": []}}), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "not confirmed"):
            importer.import_selected(("104",), plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)


if __name__ == "__main__":
    unittest.main()
