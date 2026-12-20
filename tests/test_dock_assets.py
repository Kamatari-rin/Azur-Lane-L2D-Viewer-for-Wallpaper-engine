import unittest
from get_dock_assets import DECORATIONS, OUTPUT_NAMES, prepare


class DockAssetPreparationTests(unittest.TestCase):
    def test_only_confirmed_ships_are_supported(self):
        self.assertEqual(set(DECORATIONS), {"69902", "960003"})
        self.assertEqual(set(OUTPUT_NAMES), {"rarity", "shipframe", "shipbg", "class", "faction"})

    def test_dry_run_is_local_manifest_free_and_has_origin_routes(self):
        manifest = prepare(["69902", "960003"], dry_run=True)
        self.assertEqual(manifest["origin"], "https://azurlane.nagami.moe")
        for record in manifest["ships"].values():
            self.assertEqual({value["status"] for value in record["files"].values()}, {"planned"})
            self.assertTrue(all(value["url"].startswith("https://azurlane.nagami.moe/") for value in record["files"].values()))


if __name__ == "__main__":
    unittest.main()
