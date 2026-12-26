"""Rebuild Dock classification from the JP handbook, raw mappings and audited identities."""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from tools.audit_dynamic_dualform import parse_jp_rows
from tools.audit_jp_default_skins import classify_ship

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"


def load(name):
    return json.loads((ASSETS / name).read_text(encoding="utf-8-sig"))


def build():
    handbook = {str(r["groupId"]): r for r in load("dock-source/ships-JP.json")["ships"]}
    jp = parse_jp_rows(ASSETS / "alr076-current-jp-ship-skin-template.lua")
    search = json.loads((ROOT / "src/viewer/dock-search-data.json").read_text(encoding="utf-8"))
    installed = load("dock-catalog.json")
    static = {s["shipId"]: {r["skinId"]: r for r in s["skins"]}
              for s in load("static-skin-catalog.json")["ships"]}
    visible = (set(handbook) | {r["shipId"] for r in installed}) - {"900001", "900330"}
    kinds = defaultdict(set)
    for row in installed:
        kinds[row["shipId"], row["skinId"]].add("Dynamic" if row.get("mode") == "spine" else "Live2D")
    for model in load("spine-inventory.json")["entries"] + load("spine-catalog.json")["models"]:
        for row in model["jpSkins"]:
            kinds[row["shipId"], row["skinId"]].add("Dynamic")
    pairs = {r["shipId"]: r["skinIds"] for r in load("alr085-dynamic-dualform-audit.json")["dualformPairs"]
             if r["identityConfirmed"]}
    with (ASSETS / "alr071-hashes-live2d.csv").open(encoding="utf-8-sig") as file:
        cubism = {r[0].removeprefix("live2d/") for r in csv.reader(file) if r}
    with (ASSETS / "alr071-hashes-painting.csv").open(encoding="utf-8-sig") as file:
        paintings = {r[0].removeprefix("painting/") for r in csv.reader(file) if r}
    result = {}
    counts = Counter()
    for ship in sorted(visible):
        meta = handbook.get(ship)
        skins = set(search.get(ship, {}).get("skins", [])) | set(static.get(ship, {}))
        skins.update(key for owner, key in kinds if owner == ship)
        sources = [jp[ship, key] for key in skins if (ship, key) in jp]
        category, reason = classify_ship(meta, sources)
        if not meta and sources and all(row["skinType"] == 6 for row in sources):
            category = "special"
        if category == "unknown":
            raise ValueError((ship, reason))
        info = {"category": "Research" if category == "PR/DR" else category.title() if category != "META" else category}
        if meta:
            info.update(rarity=meta["rarity"], faction=meta["nationality"], hull=meta["hullType"])
        types = set()
        for key in skins:
            row = jp.get((ship, key), {})
            record = static.get(ship, {}).get(key, {})
            tags = kinds[ship, key]
            if record.get("kind") == "live2d" or row.get("prefab") in cubism:
                tags.add("Live2D")
            if not tags and row.get("l2dDynamic"):
                tags.add("Live2D")
            if not tags and (record.get("kind") == "static" or row.get("painting") in paintings):
                tags.add("Static")
            if not tags:
                print("Unknown skin type", ship, key)
                tags.add("Unknown")
            counts.update(tags)
            types.update(tags)
        if ship in pairs and set(pairs[ship]) <= skins:
            types.add("DualForm")
            info["pair"] = pairs[ship]
        info["types"] = sorted(types)
        result[ship] = info
    print(len(result), Counter(r["category"] for r in result.values()), counts)
    print(Counter(t for r in result.values() for t in r["types"]))
    print(Counter((r["category"], r.get("rarity")) for r in result.values()))
    return result


if __name__ == "__main__":
    data = build()
    lines = [f'  "{key}": {json.dumps(value)}' for key, value in data.items()]
    (ROOT / "src/viewer/dock-facets.json").write_text("{\n" + ",\n".join(lines) + "\n}\n",
                                                     encoding="utf-8", newline="\n")
