import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import prepare_spine_bulk as bulk
from tools.spine_identities import migrate, normalize_models, normalize_static


class IdentityTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.rows = [dict(shipId=ship, skinId=skin, prefab="xinzexi", painting="xinzexi",
                          skinType="-1", mode="spine", folder="spine-painting/xinzexi")
                     for ship, skin in [("900351", "900351"), ("10517", "105170")]]
        self.model = dict(prefab="xinzexi", jpSkins=self.rows)
        self.ships = [dict(shipId=r["shipId"], skins=[dict(skinId=r["skinId"], voices=[dict(
            key="detail", audioPath="detail.ogg", available=True)])]) for r in self.rows]
        self.files = {
            "dock-catalog": self.rows, "spine-catalog": dict(models=[self.model]),
            "static-skin-catalog": dict(ships=self.ships), "dock-catalog-full": self.rows[1:],
            "alr071-ship-skin-template": {r["skinId"]: dict(id=r["skinId"], ship_group=r["shipId"],
                                                          painting="xinzexi", prefab="xinzexi")
                                          for r in self.rows},
        }
        for name, value in self.files.items():
            (self.root / (name + ".json")).write_text(json.dumps(value))

    def test_apply_and_repeat(self):
        plan = migrate(self.root)
        self.assertEqual(len(plan["changed"]), 3)
        result = migrate(self.root, True)
        self.assertEqual(plan["before"], result["before"])
        again = migrate(self.root, True)
        self.assertEqual(again["changed"], [])
        self.assertEqual(again["before"], result["after"])
        self.assertTrue((Path(result["backup"]) / "receipt.json").exists())
        catalog = json.loads((self.root / "static-skin-catalog.json").read_bytes())
        self.assertEqual(catalog["ships"][0]["skins"][0]["legacyStatic"], self.ships[0])

    def test_rollback(self):
        from prepare_static_skin_mvp import atomic_write

        def fail(path, data):
            if path == self.root / "dock-catalog.json":
                raise OSError("disk")
            atomic_write(path, data)

        with patch("prepare_static_skin_mvp.atomic_write", fail), self.assertRaises(OSError):
            migrate(self.root, True)
        for name, obj in self.files.items():
            self.assertEqual((self.root / (name + ".json")).read_text(), json.dumps(obj))

    def test_refuse_drift_or_unique_voice(self):
        self.rows[0]["painting"] = "different"
        with self.assertRaises(ValueError):
            normalize_models([self.model])
        self.rows[0]["painting"] = "xinzexi"
        self.ships[0]["skins"][0]["voices"][0]["audioPath"] = "other.wav"
        with self.assertRaises(ValueError):
            normalize_static(self.ships, normalize_models([self.model]))

    def test_generator_repeat_from_raw_and_preserve_unreviewed(self):
        self.rows.append(dict(self.rows[0], shipId="900001", skinId="900001"))
        dock = self.root / "dock-catalog.json"
        spine = self.root / "spine-catalog.json"
        with patch.object(bulk, "DOCK_PATH", dock), patch.object(bulk, "SPINE_CATALOG_PATH", spine):
            for _ in range(2):
                item = dict(json.loads(json.dumps(self.model)), status="ready",
                            package=dict(layers=["layer"], sourceHashes={"a": "b"}))
                self.assertEqual(bulk.rebuild_catalogs([item]), (2, 2))
                rows = json.loads(dock.read_bytes())
                self.assertEqual({r["shipId"] for r in rows}, {"10517", "900001"})
                model = json.loads(spine.read_bytes())["models"][0]
                self.assertEqual(model["layers"], ["layer"])
                self.assertEqual(model["jpSkins"][0]["legacyJP"], self.rows[0])
