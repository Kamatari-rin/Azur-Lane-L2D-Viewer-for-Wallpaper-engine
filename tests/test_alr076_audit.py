import unittest
from pathlib import Path
import sys
import json
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from audit_jp_default_skins import audit, base_skin, classify_ship


class Alr076AuditTests(unittest.TestCase):
    def test_base_skin_uses_exact_group_index_zero(self):
        rows = [{"id": 203141, "ship_group": 20314, "group_index": 1},
                {"id": 203140, "ship_group": 20314, "group_index": 0}]
        base, matches = base_skin(rows, "20314")
        self.assertEqual(base["id"], 203140)
        self.assertEqual(len(matches), 1)

    def test_ambiguous_group_index_zero_is_unknown_to_caller(self):
        rows = [{"id": 1, "ship_group": 20, "group_index": 0},
                {"id": 2, "ship_group": 20, "group_index": 0}]
        base, matches = base_skin(rows, "20")
        self.assertIsNone(base)
        self.assertEqual(len(matches), 2)

    def test_meta_uses_metadata_without_name_marker(self):
        category, reason = classify_ship({"handbookType": 3, "nationality": 97},
                                         [{"name": "艦船", "ship_group": 1}])
        self.assertEqual(category, "META")
        self.assertIn("nationality", reason)

    def test_conflicting_meta_metadata_is_unknown(self):
        category, _ = classify_ship({"handbookType": 3, "nationality": 1}, [])
        self.assertEqual(category, "unknown")

    def test_missing_category_is_unknown(self):
        self.assertEqual(classify_ship(None, [])[0], "unknown")
        self.assertEqual(classify_ship({"handbookType": 9}, [])[0], "unknown")

    def test_pr_requires_research_source(self):
        self.assertEqual(classify_ship({"handbookType": 2, "sources": ["RESEARCH"]}, [])[0], "PR/DR")
        self.assertEqual(classify_ship({"handbookType": 2, "sources": []}, [])[0], "unknown")

    def test_collaboration_requires_explicit_handbook_metadata(self):
        self.assertEqual(classify_ship({"handbookType": 1, "nationality": 101}, [])[0], "collaboration")
        self.assertEqual(classify_ship({"nationality": 101}, [])[0], "unknown")

    def test_audit_marks_absent_and_ambiguous_base_as_unknown(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1]) as name:
            root = Path(name)
            (root / "jp.lua").write_text(
                '_G.pg.base.ship_skin_template[2000] = {\n ship_group = 20,\n group_index = 0,\n painting = "twenty",\n}\n'
                '_G.pg.base.ship_skin_template[2001] = {\n ship_group = 20,\n group_index = 0,\n painting = "twenty2",\n}\n', encoding="utf-8")
            files = {
                "static.json": {"ships": []}, "dock.json": [],
                "full.json": [{"shipId": "10", "skinId": "1001"}, {"shipId": "20", "skinId": "2001"}],
                "meta.json": {"ships": [
                    {"groupId": 10, "templateId": 1001, "handbookType": 0, "nationality": 1, "sources": []},
                    {"groupId": 20, "templateId": 2001, "handbookType": 0, "nationality": 1, "sources": []},
                ]},
                "spine.json": {"models": []},
            }
            paths = {}
            for filename, payload in files.items():
                path = root / filename
                path.write_text(json.dumps(payload), encoding="utf-8")
                paths[filename] = path
            output = root / "audit.json"
            report = audit(lua_path=root / "jp.lua", static_path=paths["static.json"],
                           dock_path=paths["dock.json"], full_path=paths["full.json"],
                           metadata_path=paths["meta.json"], spine_path=paths["spine.json"],
                           painting_manifest_path=root / "missing.csv", output_path=output,
                           http_checker=lambda painting: {"checked": True, "available": False, "status": 404})
            statuses = {row["shipId"]: (row["status"], row["statusReason"]) for row in report["groups"]}
            self.assertEqual(statuses["10"][0], "unknown")
            self.assertIn("absent", statuses["10"][1])
            self.assertEqual(statuses["20"][0], "unknown")
            self.assertIn("multiple", statuses["20"][1])


if __name__ == "__main__":
    unittest.main()
