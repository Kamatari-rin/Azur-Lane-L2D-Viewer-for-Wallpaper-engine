import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import prepare_spine_bulk as importer


class SpineBulkReportTests(unittest.TestCase):
    def test_registration_count_uses_actual_dock_keys_and_reports_prefab_collisions(self):
        with tempfile.TemporaryDirectory() as temp:
            dock_path = Path(temp) / "dock-catalog.json"
            report_path = Path(temp) / "spine-bulk-report.json"
            dock_path.write_text(json.dumps([
                {"shipId": "1", "skinId": "101", "mode": "spine", "prefab": "chosen_prefab"},
                {"shipId": "2", "skinId": "201", "mode": "live2d", "folder": "cubism"},
            ]), encoding="utf-8")
            report = {"items": [
                {"prefab": "source_prefab", "status": "ready", "jpSkins": [
                    {"shipId": "1", "skinId": "101"}, {"shipId": "2", "skinId": "201"}],
                    "resourceBytes": 15},
                {"prefab": "failed", "status": "failed", "jpSkins": [{"shipId": "3", "skinId": "301"}]},
            ]}
            with mock.patch.object(importer, "DOCK_PATH", dock_path):
                importer.save_report(report_path, report)
            saved = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["extractedSkinIds"], 2)
            self.assertEqual(saved["registeredSkinIds"], 1)
            self.assertEqual(saved["registeredPackageMappings"], 0)
            self.assertEqual(saved["skippedRegistrationCollisions"], [
                {"prefab": "source_prefab", "shipId": "2", "skinId": "201"}])

    def test_importer_rebuild_keeps_cubism_and_existing_special_entries(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dock_path, spine_path = root / "dock-catalog.json", root / "spine-catalog.json"
            existing = [
                {"shipId": "5", "skinId": "51", "displayName": "Cubism", "folder": "cubism"},
                {"shipId": "10117", "skinId": "131172", "displayName": "Laffey",
                 "folder": "spine-painting/lafei_12", "mode": "spine", "prefab": "lafei_12"},
                {"shipId": "960003", "skinId": "9600032", "displayName": "Golden Hind",
                 "folder": "golden-hind", "mode": "dual"},
            ]
            dock_path.write_text(json.dumps(existing), encoding="utf-8")
            item = {"prefab": "fresh", "status": "ready", "jpSkins": [
                {"shipId": "8", "skinId": "81", "nameJP": "Fresh"}],
                "package": {"layers": [{"skeleton": "fresh.skel.bytes", "atlases": ["fresh.atlas"]}],
                            "sourceHashes": {"prefabMd5": "a", "resourceMd5": "b"}}}
            with mock.patch.object(importer, "DOCK_PATH", dock_path), \
                    mock.patch.object(importer, "SPINE_CATALOG_PATH", spine_path):
                first = importer.rebuild_catalogs([item])
                snapshot = json.loads(dock_path.read_text(encoding="utf-8"))
                second = importer.rebuild_catalogs([item])
            self.assertEqual(first, second)
            self.assertEqual(snapshot, json.loads(dock_path.read_text(encoding="utf-8")))
            self.assertEqual({(row["shipId"], row["skinId"]) for row in snapshot},
                             {("5", "51"), ("10117", "131172"), ("960003", "9600032"), ("8", "81")})


if __name__ == "__main__":
    unittest.main()
