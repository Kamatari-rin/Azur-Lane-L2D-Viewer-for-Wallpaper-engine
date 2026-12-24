import json
import hashlib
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
        self.source_patch = patch.object(importer, "validate_current_source", return_value="a" * 40)
        self.source_patch.start()

    def tearDown(self):
        self.patch_root.stop()
        self.source_patch.stop()
        self.temp.cleanup()

    def write_pending_journal(self, entries, expected="0" * 64):
        journal = {"schemaVersion": 1, "files": entries, "expectedReceiptSha256": expected}
        pending = self.receipt.with_name(self.receipt.name + ".pending")
        pending.write_text(json.dumps(journal), encoding="utf-8")
        return pending

    def test_dry_run_is_default_and_does_not_download_or_write(self):
        with patch.object(importer, "request_bytes", side_effect=AssertionError("dry-run downloaded")):
            result = importer.import_selected(("101",), plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["status"], "dry-run")
        self.assertFalse((self.root / "assets/static-skins/images/new_paint.png").exists())
        self.assertFalse(self.receipt.exists())

    def test_batch_limit_is_twenty(self):
        with self.assertRaisesRegex(ValueError, "at most 20"):
            importer.import_selected(tuple(str(index) for index in range(21)), plan_path=self.plan,
                                     catalog_path=self.catalog, dock_metadata_path=self.dock,
                                     receipt_path=self.receipt)

    def test_direct_apply_respects_shared_process_lock(self):
        lock = self.root / "shared.lock"
        lock.write_text(json.dumps({"pid": __import__("os").getpid()}), encoding="utf-8")
        with patch.object(importer, "_pid_alive", return_value=True), patch.object(
            importer, "request_bytes", side_effect=AssertionError("writer must be blocked")
        ):
            with self.assertRaisesRegex(RuntimeError, "already running"):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt, lock_path=lock)

    def test_malicious_journal_paths_are_rejected_before_recovery(self):
        outside = self.root.parent / "alr080-outside.png"
        self.write_pending_journal([
            {"path": str(self.catalog.resolve()), "backup": None},
            {"path": str(self.receipt.resolve()), "backup": None},
            {"path": str(outside), "backup": None},
        ])
        before = self.catalog.read_bytes()
        with self.assertRaisesRegex(RuntimeError, "uncontrolled target path"):
            importer.recover_pending_transaction(self.receipt, self.catalog)
        self.assertEqual(self.catalog.read_bytes(), before)
        self.assertTrue(self.receipt.with_name(self.receipt.name + ".pending").exists())
        outside.unlink(missing_ok=True)

        backup = self.root.parent / "alr080-external-backup.part"
        backup.write_bytes(b"external")
        self.write_pending_journal([
            {"path": str(self.catalog.resolve()), "backup": str(backup), "sha256": hashlib.sha256(b"external").hexdigest()},
            {"path": str(self.receipt.resolve()), "backup": None},
        ])
        with self.assertRaisesRegex(RuntimeError, "uncontrolled backup path"):
            importer.recover_pending_transaction(self.receipt, self.catalog)
        backup.unlink(missing_ok=True)

        traversal = self.root / "assets/static-skins/images/../outside.png"
        self.write_pending_journal([
            {"path": str(self.catalog.resolve()), "backup": None},
            {"path": str(self.receipt.resolve()), "backup": None},
            {"path": str(traversal), "backup": None},
        ])
        with self.assertRaisesRegex(RuntimeError, "uncontrolled target path"):
            importer.recover_pending_transaction(self.receipt, self.catalog)

    def test_dry_run_with_pending_journal_is_read_only_and_reports_diagnostic(self):
        pending = self.write_pending_journal([
            {"path": str(self.catalog.resolve()), "backup": None},
            {"path": str(self.receipt.resolve()), "backup": None},
        ])
        catalog_before = self.catalog.read_bytes()
        with patch.object(importer, "request_bytes", side_effect=AssertionError("dry-run downloaded")):
            result = importer.import_selected(("101",), apply=False, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertTrue(result["pendingTransaction"]["present"])
        self.assertTrue(result["pendingTransaction"]["valid"])
        self.assertEqual(self.catalog.read_bytes(), catalog_before)
        self.assertFalse(self.receipt.exists())
        self.assertTrue(pending.exists())

    def test_corrupt_or_missing_backup_does_not_partially_restore(self):
        current_catalog = self.catalog.read_bytes()
        backup = self.root / ".alr080-backup-catalog.part"
        backup.write_bytes(b"corrupt")
        entries = [
            {"path": str(self.catalog.resolve()), "backup": str(backup.resolve()),
             "sha256": hashlib.sha256(b"expected").hexdigest()},
            {"path": str(self.receipt.resolve()), "backup": None},
        ]
        self.write_pending_journal(entries)
        with self.assertRaisesRegex(RuntimeError, "backup is corrupt"):
            importer.recover_pending_transaction(self.receipt, self.catalog)
        self.assertEqual(self.catalog.read_bytes(), current_catalog)
        backup.unlink()

        self.write_pending_journal(entries)
        with self.assertRaisesRegex(RuntimeError, "backup is missing"):
            importer.recover_pending_transaction(self.receipt, self.catalog)
        self.assertEqual(self.catalog.read_bytes(), current_catalog)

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
            result = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["status"], "failed")
        self.assertIn("download failed", result["failed"][0]["error"])
        self.assertEqual(self.catalog.read_bytes(), before)
        with patch.object(importer, "request_bytes", return_value=b"broken"):
            result = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["status"], "failed")
        self.assertIn("valid PNG", result["failed"][0]["error"])
        self.assertEqual(self.catalog.read_bytes(), before)

    def test_invalid_painting_cannot_escape_image_directory(self):
        for painting in ("../outside", "nested/name", "nested\\name", "bad space", "bad?.png"):
            plan = {"status": "ready", "source": {"revision": "a" * 40}, "changes": {"newSkins": [{
                "id": 106, "ship_group": 10, "painting": painting, "skin_type": 0,
                "spine_use_live2d": 0}], "changedSkins": []}}
            self.plan.write_text(json.dumps(plan), encoding="utf-8")
            result = importer.import_selected(("106",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
            self.assertEqual(result["status"], "failed")
            self.assertIn("painting", result["failed"][0]["error"])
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

    def test_network_and_corrupt_images_fail_individually_and_receipt_keeps_successes(self):
        image = png_bytes()
        responses = [OSError("offline"), image, b"bad"]
        self.plan.write_text(json.dumps({"status": "ready", "source": {"revision": "a" * 40}, "changes": {
            "newSkins": [
                {"id": 101, "ship_group": 10, "painting": "one", "skin_type": 0, "spine_use_live2d": 0},
                {"id": 102, "ship_group": 10, "painting": "two", "skin_type": 0, "spine_use_live2d": 0},
                {"id": 107, "ship_group": 10, "painting": "three", "skin_type": 0, "spine_use_live2d": 0},
            ], "changedSkins": []}}), encoding="utf-8")
        with patch.object(importer, "request_bytes", side_effect=responses):
            result = importer.import_selected(("101", "102", "107"), apply=True, plan_path=self.plan,
                                              catalog_path=self.catalog, dock_metadata_path=self.dock,
                                              receipt_path=self.receipt,
                                              run_summary_path=self.root / "run-summary.json")
        self.assertEqual([record["skinId"] for record in result["records"]], ["102"])
        self.assertEqual({failure["skinId"] for failure in result["batches"][0]["failed"]}, {"101", "107"})
        self.assertEqual(result["failedCount"], 2)
        summary = json.loads((self.root / "run-summary.json").read_text(encoding="utf-8"))
        self.assertEqual(summary["status"], "partial")
        self.assertEqual(summary["confirmedSkinIds"], ["102"])
        self.assertNotEqual((self.root / "run-summary.json").resolve(), self.receipt.resolve())
        self.assertEqual(json.loads(self.receipt.read_text(encoding="utf-8"))["records"][0]["skinId"], "102")
        self.assertFalse((self.root / "assets/static-skins/images/one.png").exists())
        self.assertTrue((self.root / "assets/static-skins/images/two.png").exists())
        self.assertFalse((self.root / "assets/static-skins/images/three.png").exists())

    def test_interrupted_png_write_is_recovered_on_next_run(self):
        image = png_bytes()

        def interrupt_after_write(path, data):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            raise KeyboardInterrupt("stopped after PNG")

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "write_bytes_atomic", side_effect=interrupt_after_write
        ):
            with self.assertRaises(KeyboardInterrupt):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertTrue(self.receipt.with_name(self.receipt.name + ".pending").exists())
        self.assertTrue((self.root / "assets/static-skins/images/new_paint.png").exists())
        with patch.object(importer, "request_bytes", return_value=image) as request:
            result = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        request.assert_called_once()
        self.assertEqual(result["records"][0]["skinId"], "101")
        self.assertFalse(self.receipt.with_name(self.receipt.name + ".pending").exists())

    def test_interrupted_catalog_write_is_recovered_on_next_run(self):
        image = png_bytes()
        real_json_write = importer.atomic_json_write

        def interrupt_catalog(path, payload):
            real_json_write(path, payload)
            if path == self.catalog:
                raise KeyboardInterrupt("stopped after catalog")

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "atomic_json_write", side_effect=interrupt_catalog
        ):
            with self.assertRaises(KeyboardInterrupt):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertTrue(self.receipt.with_name(self.receipt.name + ".pending").exists())
        with patch.object(importer, "request_bytes", return_value=image):
            result = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["records"][0]["skinId"], "101")
        self.assertFalse(self.receipt.with_name(self.receipt.name + ".pending").exists())

    def test_interrupted_receipt_write_is_recovered_on_next_run(self):
        image = png_bytes()
        real_json_write = importer.atomic_json_write

        def interrupt_receipt(path, payload):
            if path == self.receipt:
                raise KeyboardInterrupt("stopped before receipt")
            return real_json_write(path, payload)

        with patch.object(importer, "request_bytes", return_value=image), patch.object(
            importer, "atomic_json_write", side_effect=interrupt_receipt
        ):
            with self.assertRaises(KeyboardInterrupt):
                importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertTrue(self.receipt.with_name(self.receipt.name + ".pending").exists())
        with patch.object(importer, "request_bytes", return_value=image):
            result = importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                              dock_metadata_path=self.dock, receipt_path=self.receipt)
        self.assertEqual(result["records"][0]["skinId"], "101")
        self.assertFalse(self.receipt.with_name(self.receipt.name + ".pending").exists())

    def test_source_revision_change_rejects_mixed_receipt(self):
        image = png_bytes()
        with patch.object(importer, "request_bytes", return_value=image):
            importer.import_selected(("101",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)
        with patch.object(importer, "validate_current_source", return_value="b" * 40):
            with self.assertRaisesRegex(RuntimeError, "source revision changed"):
                importer.import_selected(("102",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        changed_plan = json.loads(self.plan.read_text(encoding="utf-8"))
        changed_plan["source"] = {"revision": "b" * 40}
        self.plan.write_text(json.dumps(changed_plan), encoding="utf-8")
        with patch.object(importer, "validate_current_source", return_value="b" * 40):
            with self.assertRaisesRegex(RuntimeError, "different JP source revision"):
                importer.import_selected(("102",), apply=True, plan_path=self.plan, catalog_path=self.catalog,
                                         dock_metadata_path=self.dock, receipt_path=self.receipt)
        receipt = json.loads(self.receipt.read_text(encoding="utf-8"))
        self.assertEqual({record["skinId"] for record in receipt["records"]}, {"101"})

    def test_current_source_validation_checks_revision_and_plan_fields(self):
        self.source_patch.stop()
        try:
            plan = json.loads(self.plan.read_text(encoding="utf-8"))
            selected = [plan["changes"]["newSkins"][0]]
            current = {key: selected[0].get(key) for key in importer.SOURCE_FIELDS}
            current["l2d_animations"] = ""
            with patch.object(importer, "load_targeted_lua_rows", return_value=([current], "a" * 40)):
                self.assertEqual(importer.validate_current_source(plan, selected), "a" * 40)
            current["painting"] = "different"
            with patch.object(importer, "load_targeted_lua_rows", return_value=([current], "a" * 40)):
                with self.assertRaisesRegex(RuntimeError, "field painting"):
                    importer.validate_current_source(plan, selected)
        finally:
            self.source_patch.start()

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
        self.plan.write_text(json.dumps({"status": "ready", "source": {"revision": "a" * 40}, "changes": {"newSkins": [
            {"id": 104, "ship_group": 99, "painting": "unconfirmed", "skin_type": 0, "spine_use_live2d": 0}], "changedSkins": []}}), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "not confirmed"):
            importer.import_selected(("104",), plan_path=self.plan, catalog_path=self.catalog,
                                     dock_metadata_path=self.dock, receipt_path=self.receipt)


if __name__ == "__main__":
    unittest.main()
