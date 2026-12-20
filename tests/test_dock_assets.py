import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import get_dock_assets
from get_dock_names import load_names
from get_dock_assets import DECORATIONS, OUTPUT_NAMES, metadata_spec, prepare


def png_bytes(width=1, height=1):
    return (b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" +
            width.to_bytes(4, "big") + height.to_bytes(4, "big") +
            b"\x08\x06\x00\x00\x00" + b"IEND\xaeB`\x82")


class DockAssetPreparationTests(unittest.TestCase):
    def test_jp_names_join_strictly_on_group_id(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "ships.json"
            source.write_text('{"69902": {"groupId": 69902, "name": "ナポリ"}, "bad": {"groupId": 9, "name": "別名"}}', encoding="utf-8")
            self.assertEqual(load_names(source, {"69902"}), {"69902": "ナポリ"})
            source.write_text('{"69902": {"shipId": 69902, "name": "Не использовать"}}', encoding="utf-8")
            self.assertEqual(load_names(source, {"69902"}), {})
    def test_only_confirmed_ships_are_supported(self):
        self.assertEqual(set(DECORATIONS), {"69902", "960003"})
        self.assertEqual(set(OUTPUT_NAMES), {"rarity", "shipframe", "shipbg", "class", "faction"})

    def test_metadata_routes_are_universal_and_shared(self):
        rows = {
            "101": {"groupId": "101", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 3},
            "102": {"groupId": "102", "name": "B", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 3},
            "103": {"groupId": "103", "name": "Missing", "rarity": 5, "hullType": 999, "nationality": 6},
        }
        specs = {key: metadata_spec(row)[1] for key, row in rows.items() if metadata_spec(row)}
        self.assertEqual(set(specs), {"101", "102"})
        with tempfile.TemporaryDirectory() as temporary:
            with patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)):
                manifest = prepare([], dry_run=True, metadata=specs)
            a = manifest["ships"]["101"]["files"]["rarity"]["path"]
            b = manifest["ships"]["102"]["files"]["rarity"]["path"]
            self.assertEqual(a, b)
            self.assertTrue(a.replace("\\", "/").startswith("shared/"))

    def test_dry_run_is_local_manifest_free_and_has_origin_routes(self):
        manifest = prepare(["69902", "960003"], dry_run=True)
        self.assertEqual(manifest["origin"], "https://azurlane.nagami.moe")
        for record in manifest["ships"].values():
            self.assertEqual({value["status"] for value in record["files"].values()}, {"planned"})
            self.assertTrue(all(value["url"].startswith("https://azurlane.nagami.moe/") for value in record["files"].values()))

    def test_valid_existing_png_is_cached_without_network(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / "69902" / "rarity.png"
            target.parent.mkdir()
            for name in OUTPUT_NAMES.values():
                (target.parent / name).write_bytes(png_bytes())
            with patch.object(get_dock_assets, "ASSETS_DIR", root), patch("get_dock_assets.urllib.request.urlopen") as network:
                manifest = prepare(["69902"], dry_run=False)
            network.assert_not_called()
            self.assertEqual(manifest["ships"]["69902"]["files"]["rarity"]["status"], "cached")

    def test_corrupt_existing_png_attempts_replacement_and_reports_error(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            target = root / "69902" / "rarity.png"
            target.parent.mkdir()
            target.write_bytes(b"broken")
            with patch.object(get_dock_assets, "ASSETS_DIR", root), patch("get_dock_assets.urllib.request.urlopen", side_effect=OSError("offline")) as network:
                manifest = prepare(["69902"], dry_run=False)
            self.assertEqual(network.call_count, len(OUTPUT_NAMES))
            self.assertEqual(manifest["ships"]["69902"]["files"]["rarity"]["status"], "error")
            self.assertEqual(target.read_bytes(), b"broken")


if __name__ == "__main__":
    unittest.main()
