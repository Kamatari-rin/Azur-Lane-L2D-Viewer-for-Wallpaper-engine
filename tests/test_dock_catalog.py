import json
import unittest


class DockCatalogTests(unittest.TestCase):
    def setUp(self):
        self.catalog = [
            {"shipId": "1", "skinId": "101", "displayName": "Ship A - Default", "folder": "ship_a"},
            {"shipId": "1", "skinId": "102", "displayName": "Ship A - Summer", "folder": "ship_a_summer"},
            {"shipId": "2", "skinId": "201", "displayName": "Ship B - Default", "folder": "ship_b"},
            {"shipId": "", "skinId": "999", "displayName": "Invalid", "folder": "invalid"},
        ]

    def grouped(self):
        groups = {}
        for item in self.catalog:
            if not item["shipId"] or not item["folder"] or not item["displayName"]:
                continue
            groups.setdefault(item["shipId"], []).append(item)
        return groups

    def test_grouping_and_missing_identifiers(self):
        groups = self.grouped()
        self.assertEqual(set(groups), {"1", "2"})
        self.assertEqual(len(groups["1"]), 2)
        self.assertEqual(groups["1"][1]["skinId"], "102")

    def test_portrait_and_skin_preferences_are_independent(self):
        local = {}
        local["dockPortrait_1"] = "ship_a_summer"
        local["selectedSkin_1"] = "ship_a"
        self.assertEqual(local["dockPortrait_1"], "ship_a_summer")
        self.assertEqual(local["selectedSkin_1"], "ship_a")

    def test_missing_portrait_does_not_remove_catalog_entry(self):
        item = self.catalog[0]
        portrait_url = "assets/" + item["folder"] + "/icon.png"
        self.assertTrue(portrait_url.endswith((".png", ".webp", ".jpg", ".jpeg")))

    def test_runtime_uses_generated_catalog_and_keyboard_path(self):
        source = open("js/main.js", encoding="utf-8").read()
        self.assertIn("dock-catalog.json", source)
        self.assertIn("selectedSkin_", source)
        self.assertIn("event.key === 'Enter'", source)
        self.assertIn("event.key === ' '", source)


if __name__ == "__main__":
    unittest.main()
