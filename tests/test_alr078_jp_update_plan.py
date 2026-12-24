import json
import tempfile
import unittest
import struct
import zlib
from unittest.mock import patch
from pathlib import Path

from tools import plan_jp_library_update as planner


class Alr078PlanTests(unittest.TestCase):
    @staticmethod
    def png_bytes():
        def chunk(kind, data):
            body = kind + data
            return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xffffffff)
        header = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
        return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"\0\0\0\0\0")) + chunk(b"IEND", b"")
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
        (self.root / "dock.json").write_text("[]", encoding="utf-8")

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

    def test_baseline_lifecycle_a_to_b_accept_b_to_b_to_c(self):
        baseline = self.root / "baseline.json"
        output = self.root / "plan.json"
        (self.root / "dock.json").write_text("[]", encoding="utf-8")
        def source(path, records):
            path.write_text(json.dumps(records), encoding="utf-8")
            return path
        source_a = source(self.root / "a.json", {"100": {"id": 100, "ship_group": 10}, "101": {"id": 101, "ship_group": 10}})
        source_b = source(self.root / "b.json", {"100": {"id": 100, "ship_group": 10}, "101": {"id": 101, "ship_group": 10}, "200": {"id": 200, "ship_group": 20}})
        source_c = source(self.root / "c.json", {"100": {"id": 100, "ship_group": 10}, "101": {"id": 101, "ship_group": 10}, "200": {"id": 200, "ship_group": 20}, "300": {"id": 300, "ship_group": 30}})
        planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source_a, dock_path=self.root / "dock.json")
        self.assertFalse(baseline.exists())
        planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source_b, dock_path=self.root / "dock.json")
        self.assertEqual(json.loads(output.read_text())["counts"]["newSkins"], 1)
        imported = self.root / "imported.json"
        prepared = self.root / "prepared" / "200.png"
        prepared.parent.mkdir(); prepared.write_bytes(self.png_bytes())
        self.static.write_text(json.dumps({"ships": [{"shipId": "10", "skins": [{"skinId": "101"}]}, {"shipId": "20", "skins": [{"skinId": "200", "imagePath": str(prepared)}]}]}), encoding="utf-8")
        imported.write_text(json.dumps({"records": [{"shipId": "20", "skinId": "200", "preparedResourcePath": str(prepared)}]}), encoding="utf-8")
        planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source_b, accept=True, import_receipt_path=imported, static_path=self.static, dock_path=self.root / "dock.json")
        self.assertTrue(baseline.exists())
        accepted = json.loads(baseline.read_text())
        self.assertEqual(set(accepted["records"]), {"100", "101", "200"})
        same = planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source_b, dock_path=self.root / "dock.json")
        self.assertEqual(same["counts"]["newSkins"], 0)
        future = planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source_c, dock_path=self.root / "dock.json")
        self.assertEqual(future["counts"]["newSkins"], 1)

    def test_accept_without_import_confirmation_does_not_promote(self):
        baseline = self.root / "baseline.json"
        source = self.root / "source.json"
        source.write_text(json.dumps({"100": {"id": 100, "ship_group": 10}, "300": {"id": 300, "ship_group": 30}}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "import-receipt"):
            planner.build_plan(self.previous, self.root / "plan.json", baseline_path=baseline, source_file=source, accept=True, dock_path=self.root / "dock.json")
        self.assertFalse(baseline.exists())

    def test_fabricated_and_partial_receipts_fail_atomically(self):
        baseline = self.root / "baseline.json"; output = self.root / "plan.json"
        output.write_text(json.dumps({"status": "ready", "marker": "previous"}), encoding="utf-8")
        source = self.root / "source.json"
        source.write_text(json.dumps({"100": {"id": 100, "ship_group": 10}, "200": {"id": 200, "ship_group": 20}, "300": {"id": 300, "ship_group": 30}}), encoding="utf-8")
        receipt = self.root / "receipt.json"
        receipt.write_text(json.dumps({"records": [{"shipId": "20", "skinId": "200", "preparedResourcePath": "missing.png"}]}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "invalid import receipt"):
            planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source, accept=True, import_receipt_path=receipt, dock_path=self.root / "dock.json")
        self.assertEqual(json.loads(output.read_text())["marker"], "previous")
        self.assertFalse(baseline.exists())

    def test_fabricated_skin_id_and_corrupt_local_input_are_diagnostic(self):
        receipt = self.root / "receipt.json"
        receipt.write_text(json.dumps({"records": [{"shipId": "99", "skinId": "999", "preparedResourcePath": "x"}]}), encoding="utf-8")
        source = self.root / "source.json"
        source.write_text(json.dumps({"100": {"id": 100, "ship_group": 10}}), encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "not an exact current JP record"):
            planner.build_plan(self.previous, self.root / "plan.json", source_file=source, accept=True, import_receipt_path=receipt, static_path=self.static, dock_path=self.root / "dock.json")
        self.static.write_text("{broken", encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError, "corrupt local static catalog"):
            planner.build_plan(self.previous, self.root / "plan.json", source_file=source, static_path=self.static, dock_path=self.root / "dock.json")

    def test_receipt_rejects_missing_path_bad_png_and_mismatch(self):
        source = self.root / "source.json"; source.write_text(json.dumps({"200": {"id": 200, "ship_group": 20}}), encoding="utf-8")
        prepared = self.root / "prepared.png"; prepared.write_bytes(self.png_bytes())
        cases = [(None, self.png_bytes()), (str(prepared), b"not png"), (str(self.root / "other.png"), self.png_bytes())]
        for index, (image_path, content) in enumerate(cases):
            resource = self.root / f"resource-{index}.png"; resource.write_bytes(content)
            static = self.root / f"static-{index}.json"
            row = {"skinId": "200"}
            if image_path is not None: row["imagePath"] = image_path
            static.write_text(json.dumps({"ships": [{"shipId": "20", "skins": [row]}]}), encoding="utf-8")
            receipt = self.root / f"receipt-{index}.json"; receipt.write_text(json.dumps({"records": [{"shipId": "20", "skinId": "200", "preparedResourcePath": str(resource)}]}), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "invalid import receipt"):
                planner.build_plan(self.previous, self.root / f"plan-{index}.json", source_file=source, static_path=static, accept=True, import_receipt_path=receipt, dock_path=self.root / "dock.json")

    def test_partial_import_keeps_other_pending_skin(self):
        baseline = self.root / "baseline.json"; source = self.root / "source.json"
        source.write_text(json.dumps({"200": {"id": 200, "ship_group": 20}, "201": {"id": 201, "ship_group": 20}}), encoding="utf-8")
        prepared = self.root / "prepared.png"; prepared.write_bytes(self.png_bytes())
        self.static.write_text(json.dumps({"ships": [{"shipId": "20", "skins": [{"skinId": "200", "imagePath": str(prepared)}, {"skinId": "201", "imagePath": str(prepared)}]}]}), encoding="utf-8")
        receipt = self.root / "receipt.json"; receipt.write_text(json.dumps({"records": [{"shipId": "20", "skinId": "200", "preparedResourcePath": str(prepared)}]}), encoding="utf-8")
        planner.build_plan(self.previous, self.root / "plan.json", baseline_path=baseline, source_file=source, static_path=self.static, accept=True, import_receipt_path=receipt, dock_path=self.root / "dock.json")
        next_plan = planner.build_plan(self.previous, self.root / "next.json", baseline_path=baseline, source_file=source, static_path=self.static, dock_path=self.root / "dock.json")
        self.assertEqual([r["id"] for r in next_plan["changes"]["newSkins"]], [201])

    def test_atomic_write_failure_restores_previous_plan_and_baseline(self):
        baseline = self.root / "baseline.json"; output = self.root / "plan.json"
        old_baseline = json.dumps({"schemaVersion": 1, "records": {"100": {"id": 100, "ship_group": 10}}})
        baseline.write_text(old_baseline, encoding="utf-8"); output.write_text(json.dumps({"marker": "old"}), encoding="utf-8")
        source = self.root / "source.json"; source.write_text(json.dumps({"100": {"id": 100, "ship_group": 10}, "200": {"id": 200, "ship_group": 20}}), encoding="utf-8")
        prepared = self.root / "prepared.png"; prepared.write_bytes(self.png_bytes())
        self.static.write_text(json.dumps({"ships": [{"shipId": "20", "skins": [{"skinId": "200", "imagePath": str(prepared)}]}]}), encoding="utf-8")
        receipt = self.root / "receipt.json"; receipt.write_text(json.dumps({"records": [{"shipId": "20", "skinId": "200", "preparedResourcePath": str(prepared)}]}), encoding="utf-8")
        real_write = planner.atomic_write
        calls = []
        def fail_second(path, payload):
            calls.append(path)
            if len(calls) == 2: raise OSError("disk full")
            return real_write(path, payload)
        with self.assertRaisesRegex(OSError, "disk full"), patch.object(planner, "atomic_write", side_effect=fail_second):
            planner.build_plan(self.previous, output, baseline_path=baseline, source_file=source, static_path=self.static, accept=True, import_receipt_path=receipt, dock_path=self.root / "dock.json")
        self.assertEqual(baseline.read_text(encoding="utf-8"), old_baseline)
        self.assertEqual(json.loads(output.read_text())["marker"], "old")

    def test_source_file_is_reproducible_and_old_missing_inventory_is_dock_scoped(self):
        source = self.root / "source.json"
        source.write_text(json.dumps({"records": {"100": {"id": 100, "ship_group": 10}, "999": {"id": 999, "ship_group": 999}}}), encoding="utf-8")
        dock = self.root / "dock.json"
        dock.write_text(json.dumps([{"shipId": "10"}]), encoding="utf-8")
        plan = planner.build_plan(self.previous, self.root / "plan.json", source_file=source, dock_path=dock)
        self.assertTrue(plan["oldJpSkinsMissingFromLocalLibrary"])
        self.assertTrue(all(item["shipId"] == "10" for item in plan["oldJpSkinsMissingFromLocalLibrary"]))
        self.assertNotIn("999", [item["shipId"] for item in plan["oldJpSkinsMissingFromLocalLibrary"]])

    def test_mixed_numeric_and_text_ids_have_deterministic_sorting(self):
        result = planner.compare_snapshots({}, {"10": {"id": 10, "ship_group": 1}, "A": {"id": "A", "ship_group": 2}})
        self.assertEqual([row["id"] for row in result["newSkins"]], [10, "A"])

    def test_new_skin_only_in_current_lua_is_detected(self):
        lua = self.root / "current.lua"
        lua.write_text('_G.pg.base.ship_skin_template[300] = {\n id = 300,\n ship_group = 30,\n group_index = 0,\n name = "New",\n painting = "new",\n prefab = "new",\n skin_type = -1,\n}\n', encoding="utf-8")
        current, source = planner.load_source_file(lua)
        result = planner.compare_snapshots(planner.load_snapshot(self.previous), current)
        self.assertEqual([row["id"] for row in result["newSkins"]], [300])
        self.assertEqual(source["mode"], "lua-source-file")


if __name__ == "__main__":
    unittest.main()
