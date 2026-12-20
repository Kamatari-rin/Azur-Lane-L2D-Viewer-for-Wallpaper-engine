import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import get_dock_assets
from get_dock_names import load_names
from get_dock_assets import DECORATIONS, OUTPUT_NAMES, load_metadata, metadata_spec, prepare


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

    def test_name_loader_accepts_current_nagami_ships_envelope(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "ships.json"
            source.write_text('{"schemaVersion":4,"ships":[{"groupId":960017,"name":"メルクーリィ"}]}', encoding="utf-8")
            self.assertEqual(load_names(source, {"960017"}), {"960017": "メルクーリィ"})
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
        self.assertEqual(set(specs), {"101", "102", "103"})
        with tempfile.TemporaryDirectory() as temporary:
            with patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)):
                manifest = prepare([], dry_run=True, metadata=specs)
            a = manifest["ships"]["101"]["files"]["shipframe"]["path"]
            b = manifest["ships"]["102"]["files"]["shipframe"]["path"]
            self.assertEqual(a, b)
            self.assertTrue(a.replace("\\", "/").startswith("shared/"))

    def test_frame_suffix_uses_handbook_type(self):
        base = {"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6}
        self.assertTrue(metadata_spec({**base, "handbookType": 0})[1]["shipframe"].endswith("4.png"))
        self.assertTrue(metadata_spec({**base, "handbookType": 2})[1]["shipframe"].endswith("4_0.png"))
        self.assertTrue(metadata_spec({**base, "handbookType": 3})[1]["shipframe"].endswith("4_1.png"))
        self.assertTrue(metadata_spec({**base, "rarity": 6, "handbookType": 0})[1]["shipframe"].endswith("5.png"))

    def test_metadata_is_restricted_to_installed_catalog(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "catalog.json").write_text('[{"shipId": "1"}]', encoding="utf-8")
            (root / "ships.json").write_text('[{"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6}, {"groupId": "2", "name": "B", "rarity": 5, "hullType": 3, "nationality": 6}]', encoding="utf-8")
            self.assertEqual(set(load_metadata(root / "ships.json", root / "catalog.json")), {"1"})

    def test_current_nagami_schema_matches_group_id_without_normalization(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "catalog.json").write_text('[{"shipId": "30409"}, {"shipId": "960017"}]', encoding="utf-8")
            rows = {"schemaVersion": 4, "ships": [
                {"groupId": 30409, "name": "安土", "rarity": 6, "hullType": 4, "nationality": 3, "handbookType": 0},
                {"groupId": 960017, "name": "メルクーリィ", "rarity": 5, "hullType": 23, "nationality": 96, "handbookType": 0},
            ]}
            source = root / "current.json"
            source.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
            metadata = load_metadata(source, root / "catalog.json")
            self.assertEqual(set(metadata), {"30409", "960017"})
            self.assertEqual(metadata["960017"]["shipName"], "メルクーリィ")

    def test_metadata_download_deduplicates_shared_routes(self):
        rows = {str(i): metadata_spec({"groupId": str(i), "name": str(i), "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0})[1] for i in (1, 2)}
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", return_value=10) as fetch:
            manifest = prepare([], metadata=rows)
        self.assertEqual(fetch.call_count, 4)
        self.assertEqual(len({manifest["ships"][key]["files"]["shipframe"]["path"] for key in rows}), 1)

    def test_generated_decorations_file_matches_browser_path(self):
        row = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 0})
        outside = Path(tempfile.gettempdir()) / "dock-decorations.json"
        before = outside.read_bytes() if outside.exists() else None
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", return_value=10):
            assets_root = Path(temporary) / "assets"
            dock_ui = assets_root / "dock-ui"
            with patch.object(get_dock_assets, "ASSETS_DIR", dock_ui):
                prepare([], metadata={"1": row[1]})
            output = assets_root / "dock-decorations.json"
            self.assertTrue(output.is_file())
            self.assertIn("assets/dock-ui/shared/", output.read_text(encoding="utf-8").replace("\\", "/"))
            after = outside.read_bytes() if outside.exists() else None
            self.assertEqual(after, before)

    def test_suffixed_frame_falls_back_to_base_route(self):
        row = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 3, "nationality": 6, "handbookType": 2})
        def fetch(url, destination):
            if "_0" in url:
                raise ValueError("missing suffixed asset")
            return 10
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)), patch.object(get_dock_assets, "fetch_png", side_effect=fetch) as mocked:
            manifest = prepare([], metadata={"1": row[1]})
        frame = manifest["ships"]["1"]["files"]["shipframe"]
        self.assertEqual(frame["status"], "ready")
        self.assertTrue(frame["url"].endswith("shipframe/4.png"))
        self.assertTrue(any("shipframe/4_0.png" in call.args[0] for call in mocked.call_args_list))

    def test_unknown_icon_metadata_keeps_known_layers(self):
        spec = metadata_spec({"groupId": "1", "name": "A", "rarity": 5, "hullType": 999, "nationality": 999})
        self.assertEqual(set(spec[1]) - {"shipName", "_rarity"}, {"rarity", "shipframe", "shipbg"})

    def test_empty_metadata_does_not_fall_back_to_legacy_ships(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(get_dock_assets, "ASSETS_DIR", Path(temporary)):
            manifest = prepare(["69902"], metadata={})
        self.assertEqual(manifest["ships"], {})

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
