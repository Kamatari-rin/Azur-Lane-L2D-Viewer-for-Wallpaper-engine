import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))


def parse_rows(source):
    rows = []
    pattern = __import__("re").compile(
        r"_G\.pg\.base\.ship_skin_template\[(\d+)\]\s*=\s*\{(.*?)(?=\n\})", __import__("re").S
    )
    for match in pattern.finditer(source):
        block = match.group(2)

        def value(name):
            found = __import__("re").search(
                r'^\s*' + name + r'\s*=\s*(?:"([^"]*)"|(-?\d+))\s*,?\s*$', block, __import__("re").M
            )
            return found.group(1) if found and found.group(1) is not None else int(found.group(2)) if found else None

        rows.append({"id": int(match.group(1)), "ship_group": value("ship_group"),
                     "group_index": value("group_index"), "name": value("name"),
                     "painting": value("painting"), "prefab": value("prefab"),
                     "skin_type": value("skin_type"), "l2d_animations": value("l2d_animations"),
                     "spine_use_live2d": value("spine_use_live2d")})
    return rows


def base_skin(rows, ship_id):
    matches = [row for row in rows if str(row.get("ship_group")) == str(ship_id)
               and row.get("group_index") == 0]
    return (matches[0] if len(matches) == 1 else None), matches


def classify_ship(ship_id, dock_meta, jp_rows, category_meta):
    meta = dock_meta.get(str(ship_id), {})
    handbook = category_meta.get(str(ship_id), {}).get("handbookType", meta.get("handbookType"))
    if handbook == 2:
        return "PR/DR", "handbookType=2"
    names = " ".join(str(row.get("name", "")) for row in jp_rows
                     if str(row.get("ship_group")) == str(ship_id))
    if "META" in names.upper():
        return "META", "JP name marker"
    if 1_000_000 <= int(ship_id) < 1_100_000:
        return "collaboration", "JP collaboration ID range"
    if int(ship_id) >= 1_100_000:
        return "special", "JP special ID range"
    if handbook is None:
        return "unknown", "missing category metadata"
    return "ordinary", "JP Dock handbookType metadata"


class Alr076AuditTests(unittest.TestCase):
    def test_base_skin_uses_exact_group_index_zero_metadata(self):
        rows = [
            {"id": 203141, "ship_group": 20314, "group_index": 1, "painting": "sali_2"},
            {"id": 203140, "ship_group": 20314, "group_index": 0, "painting": "sali"},
        ]
        base, matches = base_skin(rows, "20314")
        self.assertEqual(base["id"], 203140)
        self.assertEqual(base["painting"], "sali")
        self.assertEqual(len(matches), 1)

    def test_base_skin_reports_missing_and_ambiguous_metadata(self):
        rows = [
            {"id": 1, "ship_group": 10, "group_index": 1},
            {"id": 20, "ship_group": 20, "group_index": 0},
            {"id": 21, "ship_group": 20, "group_index": 0},
        ]
        self.assertEqual(base_skin(rows, "10"), (None, []))
        base, matches = base_skin(rows, "20")
        self.assertIsNone(base)
        self.assertEqual(len(matches), 2)

    def test_classification_uses_research_and_meta_metadata(self):
        rows = [{"ship_group": 970201, "name": "ヘレナ(META)"}]
        dock = {"970201": {"handbookType": 3}}
        categories = {"970201": {"handbookType": 3}}
        self.assertEqual(classify_ship("970201", dock, rows, categories)[0], "META")
        self.assertEqual(
            classify_ship("29901", {"29901": {"handbookType": 2}}, [], {})[0],
            "PR/DR",
        )

    def test_classification_recognizes_collaboration_and_special_ranges(self):
        self.assertEqual(classify_ship("1010001", {}, [], {})[0], "collaboration")
        self.assertEqual(classify_ship("1120001", {}, [], {})[0], "special")


if __name__ == "__main__":
    unittest.main()
