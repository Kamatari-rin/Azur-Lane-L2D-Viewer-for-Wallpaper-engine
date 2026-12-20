import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import get_skin


class JapaneseSkinImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.assets = root / "assets"
        self.assets.mkdir()
        self.backgrounds = self.assets / "bg"
        self.backgrounds.mkdir()
        self.js = root / "js"
        self.js.mkdir()
        self.asset_patch = patch.multiple(
            get_skin,
            ASSETS_DIR=str(self.assets),
            BG_DIR=str(self.backgrounds),
            JS_DIR=str(self.js),
        )
        self.asset_patch.start()

    def tearDown(self):
        self.asset_patch.stop()
        self.temp.cleanup()

    def test_catalog_requests_only_japanese_mapping(self):
        mapping = {
            "1": {
                "names": {"EN": "Ship"},
                "skins": [{"prefab": "ship_1", "names": {"EN": "Summer"}, "id": "101"}],
            }
        }
        with patch.object(get_skin, "fetch_json", return_value=mapping) as fetch:
            catalog = get_skin.load_catalog()
        self.assertEqual(len(catalog), 1)
        self.assertEqual(catalog[0]["locale"], "JP")
        self.assertIn("/JP/l2d_mapping.json", fetch.call_args.args[0])
        self.assertEqual(fetch.call_count, 1)

    def test_selection_supports_one_many_first_and_all(self):
        catalog = [
            {"display_name": f"Ship {index}", "skin_code": f"ship_{index}", "folder": f"ship_{index}", "skin_id": str(index)}
            for index in range(1, 4)
        ]
        self.assertEqual(get_skin.select_catalog_items(catalog, ["ship_2"]), [catalog[1]])
        self.assertEqual(get_skin.select_catalog_items(catalog, ["ship_1", "ship_3"]), [catalog[0], catalog[2]])
        self.assertEqual(get_skin.select_catalog_items(catalog, first=2), catalog[:2])
        self.assertEqual(get_skin.select_catalog_items(catalog, all_skins=True), catalog)
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            get_skin.select_catalog_items(catalog, ["Ship"])

    def test_download_skips_valid_file_and_repairs_invalid_json_atomically(self):
        valid = self.assets / "cached.json"
        valid.write_text('{"cached": true}', encoding="utf-8")
        with patch.object(get_skin.urllib.request, "urlopen", side_effect=AssertionError("cached file was requested")):
            self.assertTrue(get_skin.download_file("https://example.invalid/cached", str(valid)))
        self.assertEqual(json.loads(valid.read_text(encoding="utf-8")), {"cached": True})

        broken = self.assets / "broken.json"
        broken.write_text("{partial", encoding="utf-8")
        with patch.object(get_skin.urllib.request, "urlopen", return_value=BytesIO(b'{"recovered": true}')):
            self.assertTrue(get_skin.download_file("https://example.invalid/recovered", str(broken)))
        self.assertEqual(json.loads(broken.read_text(encoding="utf-8")), {"recovered": True})
        self.assertFalse(Path(str(broken) + ".part").exists())

    def test_package_download_uses_only_jp_resources_and_voice_metadata(self):
        item = {
            "folder": "test_ship_skin",
            "display_name": "Test Ship - Skin",
            "skin_code": "test_ship_1",
            "ship_id": "123",
            "skin_id": "456",
            "bg": "",
        }
        model = {
            "FileReferences": {
                "Moc": "test_ship_1.moc3",
                "Physics": "test_ship_1.physics3.json",
                "Textures": ["textures/texture_00.png"],
                "Motions": {"idle": [{"File": "motions/idle.motion3.json"}]},
            }
        }
        downloaded_urls = []

        def fake_download(url, destination, overwrite=False):
            downloaded_urls.append(url)
            path = Path(destination)
            path.parent.mkdir(parents=True, exist_ok=True)
            if url.endswith(".model3.json"):
                path.write_text(json.dumps(model), encoding="utf-8")
            elif url.endswith(".animator.json"):
                path.write_text("{}", encoding="utf-8")
            elif url.endswith("states.json") or "/skins/" in url or "/JP/test_ship_1.json" in url:
                path.write_text(json.dumps({"description": "x" * 250}), encoding="utf-8")
            elif url.endswith(".json"):
                path.write_text("{}", encoding="utf-8")
            else:
                path.write_bytes(b"OggS japanese resource")
            return True

        voice_data = {"456": {"touch_head": {"cue": "head_jp", "text": "Japanese"}}}
        with patch.object(get_skin, "download_file", side_effect=fake_download), patch.object(
            get_skin, "fetch_json", return_value=voice_data
        ) as fetch_metadata:
            self.assertTrue(get_skin.download_single_skin(item))

        self.assertTrue(get_skin.is_skin_complete(item["folder"]))
        self.assertTrue(any("/JP/voices/test_ship_1/head_jp.ogg" in url for url in downloaded_urls))
        self.assertTrue(all("/EN/" not in url and "/CN/" not in url for url in downloaded_urls))
        self.assertTrue(all("/JP/" in call.args[0] for call in fetch_metadata.call_args_list))
        self.assertTrue((self.assets / item["folder"] / "sounds" / "touch_head.ogg").is_file())

    def test_missing_assets_are_reported_and_partial_skin_is_not_catalogued(self):
        skin = self.assets / "partial_skin"
        skin.mkdir()
        (skin / "meta.json").write_text("{}", encoding="utf-8")
        (skin / "partial_skin.animator.json").write_text("{}", encoding="utf-8")
        (skin / "states.json").write_text("{}", encoding="utf-8")
        model = {"FileReferences": {"Moc": "model.moc3", "Textures": ["textures/one.png"], "Motions": {}}}
        (skin / "partial_skin.model3.json").write_text(json.dumps(model), encoding="utf-8")

        missing = get_skin.skin_missing_resources("partial_skin")
        self.assertIn("model.moc3", missing)
        self.assertIn("textures/one.png", missing)
        get_skin.rebuild_js_lists()
        catalog = (self.js / "charData.js").read_text(encoding="utf-8")
        self.assertNotIn("partial_skin", catalog)

    def test_batch_continues_after_per_skin_failure_and_writes_report(self):
        items = [
            {"display_name": "Broken", "folder": "broken", "skin_code": "broken"},
            {"display_name": "Also Broken", "folder": "also_broken", "skin_code": "also_broken"},
        ]
        with patch.object(
            get_skin, "download_single_skin", side_effect=[RuntimeError("network failed"), False]
        ) as download, patch.object(
            get_skin, "rebuild_js_lists"
        ):
            ready, total = get_skin.download_batch(items)
        self.assertEqual((ready, total), (0, 2))
        self.assertEqual(download.call_count, 2)
        report = json.loads((self.assets / "import-report.json").read_text(encoding="utf-8"))
        self.assertEqual(report["language"], "ja-JP")
        self.assertEqual(len(report["skins"]), 2)
        self.assertTrue(report["skins"][0]["missing"])


if __name__ == "__main__":
    unittest.main()
