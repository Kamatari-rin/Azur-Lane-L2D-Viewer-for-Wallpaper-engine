import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_static_skin_mvp import png_bytes
from tools import skin_ops as ops, skin_portraits as portraits


class PortraitTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.assets = self.root / "assets"
        self.assets.mkdir()
        self.catalog = self.assets / "static-skin-catalog.json"
        self.first = dict(skinId="10", painting="first", isDefault=True,
                          voices=[dict(key="home", available=True, cue="cv-1/home")])
        self.second = dict(skinId="11", painting="second", dockPortraitAvailable=False,
                           imagePath="assets/static-skins/images/second.png", voices=[])
        self.save({"ships": [dict(shipId="1", skins=[self.first, self.second])]})
        self.file = self.root / "given.png"
        self.file.write_bytes(png_bytes(216, 288, fill=127))

    def save(self, data):
        self.catalog.write_text(json.dumps(data))

    def extract(self, **kwargs):
        return ops.portrait_extract("11", root=self.root, **kwargs)

    def install(self, **kwargs):
        return ops.portrait_install("11", self.file, provenance="fixture", root=self.root, **kwargs)

    def test_exact_cache_plan_apply_repeat(self):
        icon = self.root / portraits.ICONS / "second.png"
        icon.parent.mkdir(parents=True)
        icon.write_bytes(self.file.read_bytes())
        self.second["dockPortraitPath"] = portraits.ICONS + "second.png"
        self.save({"ships": [dict(shipId="1", skins=[self.first, self.second])]})
        snapshot = {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        with patch.object(portraits.library, "download", side_effect=AssertionError), patch.object(
                portraits.device, "adb_output", side_effect=AssertionError):
            plan = self.extract(online=True, adb="unused")
            self.assertEqual(plan["items"][0]["state"], "unregistered")
            self.assertEqual(snapshot, {p: p.read_bytes() for p in self.root.rglob("*") if p.is_file()})
            result = self.extract(apply=True, online=True, adb="unused")
            self.assertEqual(result["summary"]["results"], {"registered": 1})
            repeat = self.extract(apply=True)
        self.assertEqual(repeat["summary"]["results"], {"unchanged": 1})
        self.assertEqual(repeat["summary"]["after"], result["summary"]["after"])
        first, second = json.loads(self.catalog.read_bytes())["ships"][0]["skins"]
        self.assertEqual(first, self.first)
        self.assertEqual(second["imagePath"], self.second["imagePath"])
        self.assertTrue(second["dockPortraitAvailable"])
        with self.assertRaises(RuntimeError):
            self.extract(apply=True, expected_hash=plan["summary"]["before"])

    def test_invalid_file(self):
        self.file.unlink()
        self.assertEqual(self.install()["items"][0]["result"], "blocked")
        for data in [b"bad", png_bytes(216, 288)[:-2], png_bytes(216, 288, fill=255)]:
            self.file.write_bytes(data)
            self.assertEqual(self.install()["items"][0]["reason"], "invalid-png")

        self.file.write_bytes(png_bytes(216, 287))
        self.assertIn("unsupported-png", self.install()["items"][0]["reason"])

    def test_no_clobber(self):
        target = self.root / self.install()["items"][0]["target"]
        target.parent.mkdir(parents=True)
        other = png_bytes(216, 288, fill=50)
        target.write_bytes(other)
        self.assertEqual(self.install(apply=True)["items"][0]["reason"], "destination-conflict")
        self.assertEqual(target.read_bytes(), other)
        self.file.write_bytes(png_bytes(216, 288, fill=120))
        result = self.install(apply=True)
        self.assertEqual(result["summary"]["results"], {"registered": 1})
        self.assertEqual(self.install(apply=True)["summary"]["results"], {"unchanged": 1})
        self.assertEqual(target.read_bytes(), other)

    def test_ambiguity(self):
        self.save({"ships": [dict(shipId=x, skins=[self.second]) for x in ("1", "2")]})
        with self.assertRaises(ValueError):
            self.extract()
        self.assertEqual(self.extract(ship_id="2")["items"][0]["shipId"], "2")
        (self.assets / "alr071-ship-skin-template.json").write_text(json.dumps({
            "11": dict(id=11, ship_group=1, painting="other")}))
        self.assertEqual(self.extract(ship_id="1")["items"][0]["reason"], "ambiguous-painting")

    def test_unrelated_dock_and_source_failure(self):
        (self.assets / "dock-catalog-full.json").write_text(json.dumps([dict(shipId="1", skinId="11",
            portraitSource="https://example.invalid/first.png", portraitPath="assets/dock-full/portraits/1.png")]))
        before = self.catalog.read_bytes()
        with patch.object(portraits.library, "download", side_effect=TimeoutError("timeout")):
            item = self.extract(apply=True, online=True)["items"][0]
        self.assertEqual(item["result"], "blocked")
        self.assertIn("timeout", item["errors"])
        self.assertEqual(before, self.catalog.read_bytes())

    def test_rollback_and_drift(self):
        original = self.catalog.read_bytes()
        write = portraits.static.atomic_write

        def fail_receipt(path, data):
            if path.name == "receipt.json":
                raise OSError("no space")
            write(path, data)

        with patch.object(portraits.static, "atomic_write", side_effect=fail_receipt):
            with self.assertRaises(OSError):
                self.install(apply=True)
        self.assertEqual(self.catalog.read_bytes(), original)
        publish = portraits.publish_catalog

        def race(*args):
            self.catalog.write_bytes(original + b" ")
            return publish(*args)

        with patch.object(portraits, "publish_catalog", side_effect=race):
            with self.assertRaisesRegex(RuntimeError, "drift"):
                self.install(apply=True)
        self.assertEqual(self.catalog.read_bytes(), original + b" ")

    def test_batch_install_preserves_order_and_rejects_painting(self):
        image = self.assets / "static-skins/images/second.png"
        image.parent.mkdir(parents=True)
        image.write_bytes(self.file.read_bytes())
        result = ops.portrait_install(["11", "10"], [image, self.file], root=self.root,
                                      provenance="owner", apply=True)
        self.assertEqual(result["items"][0]["reason"], "painting-not-portrait")
        self.assertEqual(result["items"][1]["result"], "registered")
        first, second = json.loads(self.catalog.read_bytes())["ships"][0]["skins"]
        self.assertEqual(first["dockPortraitProvenance"], dict(kind="user", provenance="owner"))
        self.assertEqual(first["voices"], self.first["voices"])
        self.assertEqual(second, self.second)

    def test_audit_uses_only_exact_pairs_and_local_legacy(self):
        audit = {"issues": [dict(shipId="1", skinId="11", role="dock-portrait", painting="first"),
                            dict(shipId="1", skinId="10", role="voice-line")]}
        cached = self.assets / "jp-library/media/second/portrait.png"
        cached.parent.mkdir(parents=True)
        cached.write_bytes(self.file.read_bytes())
        result = ops.portrait_extract(audit=audit, root=self.root, apply=True)
        self.assertEqual(result["summary"]["identities"], 1)
        self.assertEqual(result["items"][0]["painting"], "second")
        self.assertEqual(result["items"][0]["source"]["kind"], "legacy")
        self.assertEqual((self.root / result["items"][0]["target"]).read_bytes(), cached.read_bytes())

    def test_spine_mapping_requires_matching_package(self):
        dock = dict(folder="spine-painting/exact", prefab="exact", mode="spine")
        row = dict(shipId="1", source="spine", prefab="different", painting="exact",
                   package="spine-painting/other")
        with self.assertRaisesRegex(ValueError, "unconfirmed-spine"):
            portraits.exact_key(("1", "11"), {"matches": [row]}, dock)
        row["package"] = dock["folder"]
        self.assertEqual(portraits.exact_key(("1", "11"), {"matches": [row]}, dock), "exact")

    def test_full_dock_digest_must_match(self):
        path = self.assets / "dock-full/portraits/1.png"
        path.parent.mkdir(parents=True)
        path.write_bytes(self.file.read_bytes())
        url = portraits.static.skin_record(dict(id=11, painting="second"))["dockPortraitSource"]
        row = dict(portraitSource=url, portraitPath="assets/dock-full/portraits/1.png", portraitSha256="bad")
        (self.assets / "dock-catalog-full.json").write_text(json.dumps([row]))
        item = self.extract()["items"][0]
        self.assertIn("dock: Full Dock hash mismatch", item["errors"])
        self.assertEqual(item["result"], "blocked")

    def test_only_exact_manifest_bundle_passes(self):
        source = portraits.PortraitSources(self.root, {}, True, False, "adb", "device")
        source.remote = {"shipyardicon/second": {"size": 3, "md5": "0" * 32}}

        def pull(args, **kwargs):
            self.assertTrue(args[-2].endswith("AssetBundles/shipyardicon/second"))
            Path(args[-1]).write_bytes(b"bad")

        with patch.object(portraits.subprocess, "run", side_effect=pull), patch.object(
                portraits, "recover_image") as decode:
            data, _, errors = source.resolve("second", "11")
        self.assertIsNone(data)
        self.assertIn("bundle-checksum", errors)
        decode.assert_not_called()

    def test_unsupported_format_and_invalid_declared_file(self):
        path = self.root / portraits.ICONS / "second.png"
        path.parent.mkdir(parents=True)
        path.write_bytes(b"not PNG")
        self.second.update(dockPortraitPath=portraits.ICONS + "second.png", dockPortraitAvailable=True)
        self.first.update(dockPortraitPath=portraits.ICONS + "first.webp", dockPortraitAvailable=True)
        self.save({"ships": [dict(shipId="1", skins=[self.first, self.second])]})
        plan = ops.portrait_extract(all_skins=True, root=self.root)
        self.assertEqual(plan["summary"]["state"], {"unknown": 1, "invalid": 1})
        self.assertEqual(path.read_bytes(), b"not PNG")
