import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import get_skin


class DockCatalogTests(unittest.TestCase):
    def test_rebuild_registers_only_complete_catalog_confirmed_l2d_packages(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            assets, js, bg = root / "assets", root / "js", root / "bg"
            assets.mkdir()
            js.mkdir()
            bg.mkdir()
            (assets / "static-skin-catalog.json").write_text(json.dumps({
                "ships": [{"shipId": "55", "skins": [
                    {"skinId": "5501", "kind": "live2d", "animationPrefab": "Offline_1"},
                    {"skinId": "5502", "kind": "live2d", "animationPrefab": "partial_1"},
                    {"skinId": "5503", "kind": "static", "animationPrefab": "static_1"},
                ]}]
            }), encoding="utf-8")

            def make_package(folder, code, skin_id, with_texture=True):
                package = assets / folder
                (package / "motions").mkdir(parents=True)
                (package / "textures").mkdir()
                (package / "meta.json").write_text(json.dumps({
                    "shipId": "55", "skinId": skin_id, "skinCode": code,
                    "displayName": folder,
                }), encoding="utf-8")
                (package / f"{folder}.model3.json").write_text(json.dumps({
                    "Name": code,
                    "FileReferences": {
                        "Moc": f"{code}.moc3",
                        "Physics": f"{code}.physics3.json",
                        "Textures": ["textures/texture_00.png"],
                        "Motions": {"idle": [{"File": "motions/idle.motion3.json"}]},
                    },
                }), encoding="utf-8")
                (package / f"{folder}.animator.json").write_text("{}", encoding="utf-8")
                (package / "states.json").write_text("{}", encoding="utf-8")
                (package / f"{code}.moc3").write_bytes(b"moc")
                (package / f"{code}.physics3.json").write_text("{}", encoding="utf-8")
                (package / "motions" / "idle.motion3.json").write_text("{}", encoding="utf-8")
                if with_texture:
                    (package / "textures" / "texture_00.png").write_bytes(b"png")

            make_package("offline_package", "offline_1", "5501")
            make_package("partial_package", "partial_1", "5502", with_texture=False)
            with mock.patch.multiple(get_skin, ASSETS_DIR=str(assets), JS_DIR=str(js), BG_DIR=str(bg)):
                get_skin.rebuild_js_lists()
                marker = assets / "offline_package" / get_skin.JP_ORIGIN_MARKER
                self.assertTrue(marker.is_file())
                self.assertFalse((assets / "partial_package" / get_skin.JP_ORIGIN_MARKER).exists())
                first_catalog = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))
                get_skin.rebuild_js_lists()
                second_catalog = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))

            self.assertEqual(first_catalog, second_catalog)
            self.assertEqual([(item["shipId"], item["skinId"], item["folder"]) for item in first_catalog],
                             [("55", "5501", "offline_package")])

    def test_catalog_groups_multiple_skins_and_skips_missing_ids(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            rows = {
                "ship_a": {"shipId": 1, "skinId": 101, "displayName": "Ship A - Default"},
                "ship_a_summer": {"shipId": 1, "skinId": 102, "displayName": "Ship A - Summer"},
                "ship_b": {"shipId": 2, "skinId": 201, "displayName": "Ship B"},
                "missing_id": {"skinId": 301, "displayName": "No ship ID"},
            }
            for folder, meta in rows.items():
                target = root / folder
                target.mkdir()
                (target / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
            names = {folder: meta["displayName"] for folder, meta in rows.items()}
            catalog = get_skin.build_dock_catalog(root, {name: folder for folder, name in names.items()})
            groups = {}
            for item in catalog:
                groups.setdefault(item["shipId"], []).append(item)
            self.assertEqual(set(groups), {"1", "2"})
            self.assertEqual([item["skinId"] for item in groups["1"]], ["101", "102"])

    def test_rebuild_cli_uses_local_files_and_writes_catalog(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            assets, js, bg = root / "assets", root / "js", root / "bg"
            assets.mkdir()
            js.mkdir()
            bg.mkdir()
            skin = assets / "offline_skin"
            skin.mkdir()
            (skin / "meta.json").write_text(json.dumps({
                "shipId": "55", "skinId": "5501", "displayName": "Offline Ship - Skin"
            }), encoding="utf-8")
            with mock.patch.multiple(get_skin, ASSETS_DIR=str(assets), JS_DIR=str(js), BG_DIR=str(bg)), \
                    mock.patch.object(get_skin, "is_skin_complete", return_value=True):
                self.assertEqual(get_skin.main(["--rebuild-catalog"]), 0)
            saved = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))
            self.assertEqual(saved, [{
                "shipId": "55", "skinId": "5501",
                "displayName": "Offline Ship - Skin", "folder": "offline_skin"
            }])

    def test_normal_rebuild_preserves_valid_spine_rows_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            assets, js, bg = root / "assets", root / "js", root / "bg"
            assets.mkdir(); js.mkdir(); bg.mkdir()
            skin = assets / "cubism_skin"
            skin.mkdir()
            (skin / "meta.json").write_text(json.dumps({
                "shipId": "246", "skinId": "246001", "displayName": "Cubism"}), encoding="utf-8")
            package = assets / "spine-painting" / "test_prefab"
            package.mkdir(parents=True)
            (package / "test.skel.bytes").write_bytes(b"skeleton")
            (package / "test.atlas").write_text("page.png\nsize: 1,1\n", encoding="utf-8")
            spine = {"schemaVersion": 1, "models": [{"prefab": "test_prefab",
                "folder": "spine-painting/test_prefab", "layers": [{"skeleton": "test.skel.bytes",
                "atlases": ["test.atlas"]}], "jpSkins": [{"shipId": "77", "skinId": "77001"}]},
                {"prefab": "lafei_12", "folder": "spine-painting/lafei_12",
                 "jpSkins": [{"shipId": "10117", "skinId": "131172"}]},
                {"prefab": "jinluhao_4", "folder": "spine-painting/jinluhao_4",
                 "jpSkins": [{"shipId": "960003", "skinId": "9600033"}]}]}
            (assets / "spine-catalog.json").write_text(json.dumps(spine), encoding="utf-8")
            # Laffey and Golden Hind have their own existing Viewer entries.
            preserved = [{"shipId": "10117", "skinId": "131172", "displayName": "Laffey",
                          "folder": "lafei_12", "mode": "spine", "prefab": "lafei_12"},
                         {"shipId": "960003", "skinId": "9600032", "displayName": "Golden Hind",
                          "folder": "special", "mode": "dual"},
                         {"shipId": "77", "skinId": "77001", "displayName": "Spine",
                          "folder": "spine-painting/test_prefab", "mode": "spine", "prefab": "test_prefab"}]
            (assets / "dock-catalog.json").write_text(json.dumps(preserved), encoding="utf-8")
            with mock.patch.multiple(get_skin, ASSETS_DIR=str(assets), JS_DIR=str(js), BG_DIR=str(bg)), \
                    mock.patch.object(get_skin, "is_skin_complete", return_value=True):
                self.assertEqual(get_skin.main(["--rebuild-catalog"]), 0)
                first = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))
                self.assertEqual(get_skin.main(["--rebuild-catalog"]), 0)
                second = json.loads((assets / "dock-catalog.json").read_text(encoding="utf-8"))
            self.assertEqual(first, second)
            self.assertEqual({(x["shipId"], x["skinId"]) for x in second},
                             {("246", "246001"), ("77", "77001"), ("960003", "9600032"),
                              ("10117", "131172"), ("960003", "9600033")})
            self.assertEqual(next(x for x in second if x["skinId"] == "77001")["mode"], "spine")
            self.assertEqual(next(x for x in second if x["skinId"] == "9600032")["mode"], "dual")


if __name__ == "__main__":
    unittest.main()
