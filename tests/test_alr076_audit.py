import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from audit_jp_default_skins import base_skin, classify_ship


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


if __name__ == "__main__":
    unittest.main()
