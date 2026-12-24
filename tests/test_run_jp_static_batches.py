import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

from tools import run_jp_static_batches as runner


def png_bytes():
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)

    header = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(
        b"IDAT", zlib.compress(b"\0\xff\x00\x00\xff")) + chunk(b"IEND", b"")


class StaticBatchRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.plan = self.root / "plan.json"
        self.catalog = self.root / "catalog.json"
        self.dock = self.root / "dock.json"
        self.receipt = self.root / "receipt.json"
        self.report = self.root / "report.json"
        self.lock = self.root / "runner.lock"
        self.rows = [
            {"id": 101, "ship_group": 10, "name": "One", "painting": "one", "skin_type": 0, "spine_use_live2d": 0},
            {"id": 102, "ship_group": 10, "name": "Two", "painting": "two", "skin_type": 0, "spine_use_live2d": 0},
            {"id": 103, "ship_group": 10, "name": "Dynamic", "painting": "dynamic", "skin_type": 2, "spine_use_live2d": 0},
            {"id": 104, "ship_group": 99, "name": "Unconfirmed", "painting": "unconfirmed", "skin_type": 0, "spine_use_live2d": 0},
        ]
        self.plan.write_text(json.dumps({"status": "ready", "source": {"revision": "a" * 40},
                                         "changes": {"newSkins": self.rows, "changedSkins": []}}), encoding="utf-8")
        self.catalog.write_text(json.dumps({"schemaVersion": 1, "ships": [{
            "shipId": "10", "name": "Ship", "skins": []}]}), encoding="utf-8")
        self.dock.write_text(json.dumps({"ships": [{"groupId": 10, "name": "Dock ship"}]}), encoding="utf-8")
        self.importer_root_patch = patch.object(runner.importer, "ROOT", self.root)
        self.importer_root_patch.start()
        self.runner_root_patch = patch.object(runner, "ROOT", self.root)
        self.runner_root_patch.start()

    def tearDown(self):
        self.runner_root_patch.stop()
        self.importer_root_patch.stop()
        self.temp.cleanup()

    def test_dry_run_discovers_only_missing_confirmed_static_rows_without_writes(self):
        before = self.catalog.read_bytes()
        with patch.object(runner.importer, "validate_current_source", return_value="a" * 40):
            result = runner.run_batches(plan_path=self.plan, catalog_path=self.catalog,
                                        dock_metadata_path=self.dock, receipt_path=self.receipt,
                                        report_path=self.report, lock_path=self.lock)
        self.assertEqual(result["status"], "dry-run")
        self.assertEqual(result["selectedSkinIds"], ["101", "102"])
        self.assertEqual(result["candidateCount"], 2)
        self.assertFalse(self.report.exists())
        self.assertFalse(self.lock.exists())
        self.assertEqual(self.catalog.read_bytes(), before)

    def test_apply_requires_max_skins_and_splits_batches_at_twenty(self):
        rows = [{"id": index, "ship_group": 10, "name": str(index), "painting": f"p{index}",
                 "skin_type": 0, "spine_use_live2d": 0} for index in range(101, 126)]
        self.plan.write_text(json.dumps({"status": "ready", "source": {"revision": "a" * 40},
                                         "changes": {"newSkins": rows, "changedSkins": []}}), encoding="utf-8")
        imported_so_far = []

        def fake(ids, **kwargs):
            imported_so_far.extend(ids)
            return {"status": "imported", "sourceRevision": "a" * 40,
                    "records": [{"skinId": value, "status": "downloaded"} for value in imported_so_far],
                    "failed": []}
        with self.assertRaisesRegex(ValueError, "required for apply"):
            runner.run_batches(apply=True, plan_path=self.plan, catalog_path=self.catalog,
                               dock_metadata_path=self.dock, receipt_path=self.receipt,
                               report_path=self.report, lock_path=self.lock,
                               source_validator=lambda _plan, _rows: "a" * 40)
        with patch.object(runner.importer, "import_selected", side_effect=fake) as importer_call:
            result = runner.run_batches(apply=True, max_skins=25, plan_path=self.plan,
                                        catalog_path=self.catalog, dock_metadata_path=self.dock,
                                        receipt_path=self.receipt, report_path=self.report, lock_path=self.lock,
                                        source_validator=lambda _plan, _rows: "a" * 40)
        self.assertEqual([len(call.args[0]) for call in importer_call.call_args_list], [20, 5])
        self.assertEqual(result["importedCount"], 25)
        self.assertEqual(len(result["batches"]), 2)
        self.assertFalse(self.lock.exists())
        self.assertTrue(self.report.exists())

    def test_lock_conflict_prevents_apply(self):
        self.lock.write_text(json.dumps({"pid": __import__("os").getpid()}), encoding="utf-8")
        with patch.object(runner.importer, "import_selected") as importer_call:
            with self.assertRaisesRegex(RuntimeError, "already running"):
                runner.run_batches(apply=True, max_skins=2, plan_path=self.plan, catalog_path=self.catalog,
                                   dock_metadata_path=self.dock, receipt_path=self.receipt,
                                   report_path=self.report, lock_path=self.lock,
                                   source_validator=lambda _plan, _rows: "a" * 40)
        importer_call.assert_not_called()

    def test_report_keeps_confirmed_records_and_individual_failures(self):
        def fake(ids, **kwargs):
            return {"status": "imported", "sourceRevision": "a" * 40,
                    "records": [{"skinId": ids[0], "status": "downloaded"}],
                    "failed": [{"skinId": ids[1], "error": "offline"}]}

        with patch.object(runner.importer, "import_selected", side_effect=fake):
            result = runner.run_batches(apply=True, max_skins=2, plan_path=self.plan, catalog_path=self.catalog,
                                        dock_metadata_path=self.dock, receipt_path=self.receipt,
                                        report_path=self.report, lock_path=self.lock,
                                        source_validator=lambda _plan, _rows: "a" * 40)
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["importedCount"], 1)
        self.assertEqual(result["failedCount"], 1)
        report = json.loads(self.report.read_text(encoding="utf-8"))
        self.assertEqual(report["confirmedSkinIds"], ["101"] if "confirmedSkinIds" in report else ["101"])
        self.assertEqual(report["failed"][0]["skinId"], "102")

    def test_valid_local_png_and_catalog_record_are_not_candidates(self):
        catalog = {"schemaVersion": 1, "ships": [{"shipId": "10", "name": "Ship",
                                                    "skins": [{"skinId": "101"}]}]}
        self.catalog.write_text(json.dumps(catalog), encoding="utf-8")
        image = self.root / "assets/static-skins/images/one.png"
        image.parent.mkdir(parents=True)
        image.write_bytes(png_bytes())
        with patch.object(runner.importer, "validate_current_source", return_value="a" * 40):
            result = runner.run_batches(plan_path=self.plan, catalog_path=self.catalog,
                                        dock_metadata_path=self.dock, receipt_path=self.receipt,
                                        report_path=self.report, lock_path=self.lock)
        self.assertEqual(result["selectedSkinIds"], ["102"])


if __name__ == "__main__":
    unittest.main()
