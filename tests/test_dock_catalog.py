import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class DockCatalogTests(unittest.TestCase):
    def catalog(self):
        source = (ROOT / "js" / "charData.js").read_text(encoding="utf-8")
        entries = re.findall(r'"([^"]+)":\s*"([^"]+)"', source)
        groups = {}
        for name, folder in entries:
            meta_path = ROOT / "assets" / folder / "meta.json"
            model_path = ROOT / "assets" / folder / (folder + ".model3.json")
            if not meta_path.is_file() or not model_path.is_file():
                continue
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            ship_id = str(meta.get("shipId") or name.split(" - ", 1)[0])
            groups.setdefault(ship_id, []).append(folder)
        return entries, groups

    def test_local_live2d_skins_are_grouped_by_ship(self):
        entries, groups = self.catalog()
        self.assertEqual(len(entries), 242)
        self.assertEqual(sum(map(len, groups.values())), 242)
        self.assertEqual(len(groups["69902"]), 3)
        self.assertGreater(sum(len(skins) > 1 for skins in groups.values()), 0)

    def test_dock_persistence_key_is_present(self):
        source = (ROOT / "js" / "main.js").read_text(encoding="utf-8")
        self.assertIn("dockPortrait_", source)
        self.assertIn("buildDockCatalog", source)
        self.assertIn("hideDock", source)


if __name__ == "__main__":
    unittest.main()
