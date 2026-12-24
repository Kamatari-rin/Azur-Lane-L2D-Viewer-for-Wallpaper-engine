import json
import tempfile
import unittest
from pathlib import Path

from tools import plan_jp_library_update as planner


class Alr078PlanTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.previous = self.root / "previous.json"
        self.previous.write_text(json.dumps({
            "100": {"id": 100, "ship_group": 10, "painting": "old"},
            "101": {"id": 101, "ship_group": 10, "painting": "changed"},
        }), encoding="utf-8")
        self.static = self.root / "static.json"
        self.static.write_text(json.dumps({"ships": [{"shipId": "10", "skins": [{"skinId": "101"}]}]}), encoding="utf-8")
        self.manifest = self.root / "manifest.json"
        self.manifest.write_text(json.dumps({"skins": [{"shipId": "10", "skinId": "100"}]}), encoding="utf-8")

    def tearDown(self):
        self.temp.cleanup()

    def test_compare_and_local_annotation_is_idempotent(self):
        current = {
            "100": {"id": 100, "ship_group": 10, "painting": "old"},
            "101": {"id": 101, "ship_group": 10, "painting": "changed-now"},
            "200": {"id": 200, "ship_group": 20, "painting": "new"},
        }
        def fetcher():
            return current, {"revision": "a" * 40, "sha256": "b" * 64, "url": "test", "recordCount": 3}
        output = self.root / "plan.json"
        first = planner.build_plan(self.previous, output, fetcher, self.static, self.manifest)
        second = planner.build_plan(self.previous, output, fetcher, self.static, self.manifest)
        self.assertEqual(first, second)
        self.assertEqual(first["counts"], {"newShipGroups": 1, "newSkins": 1, "changedSkins": 1, "removedSkinIds": 0})
        self.assertEqual(first["changes"]["newSkins"][0]["localLibraryStatus"], "new_to_local_library")
        self.assertEqual(first["changes"]["changedSkins"][0]["localLibraryStatus"], "already_registered")

    def test_source_unavailable_is_explicit(self):
        output = self.root / "plan.json"
        plan = planner.build_plan(self.previous, output, lambda: (_ for _ in ()).throw(RuntimeError("offline")), self.static, self.manifest)
        self.assertEqual(plan["status"], "source_unavailable")
        self.assertIn("offline", plan["error"])
        self.assertEqual(plan["changes"]["newSkins"], [])

    def test_ambiguous_source_metadata_is_not_compared(self):
        output = self.root / "plan.json"
        plan = planner.build_plan(self.previous, output,
                                  lambda: ({"100": {"id": 100}}, {"ambiguousSkinIds": ["100"]}),
                                  self.static, self.manifest)
        self.assertEqual(plan["status"], "source_unavailable")
        self.assertIn("ambiguous", plan["error"])

    def test_unavailable_source_retains_previous_plan(self):
        output = self.root / "plan.json"
        output.write_text(json.dumps({"status": "ready", "counts": {"newSkins": 2}}), encoding="utf-8")
        plan = planner.build_plan(self.previous, output,
                                  lambda: (_ for _ in ()).throw(RuntimeError("offline")),
                                  self.static, self.manifest)
        self.assertEqual(plan["previousPlanRetained"]["counts"]["newSkins"], 2)

    def test_changed_metadata_keeps_before_and_after(self):
        current = {"100": {"id": 100, "ship_group": 10, "painting": "new-painting"}}
        plan = planner.build_plan(self.previous, self.root / "plan.json",
                                  lambda: (current, {"revision": "c" * 40, "sha256": "d" * 64}),
                                  self.static, self.manifest)
        change = plan["changes"]["changedSkins"][0]
        self.assertEqual(change["before"]["painting"], "old")
        self.assertEqual(change["after"]["painting"], "new-painting")


if __name__ == "__main__":
    unittest.main()
