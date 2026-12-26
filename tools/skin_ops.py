"""Offline JP Skin lookup. Build Viewer once with npm run build."""
import argparse
import csv
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from prepare_static_skin_mvp import parse_targeted_lua_rows, voice_records
from tools.import_jp_static_incremental import plan_rows


def pick(row, fields):
    return {key: row[key] for key in fields.split() if key in row}


def metadata(path):
    try:
        data = json.loads(path.read_bytes())
        if not isinstance(data, dict):
            raise ValueError
    except FileNotFoundError:
        return {"status": "missing" if path.parent.is_dir() else "cache-absent", "actions": {}}
    except (ValueError, OSError):
        return {"status": "invalid", "actions": {}}
    actions = {v["key"]: pick(v, "cue own") for v in voice_records(data)}
    primary = bool(actions)
    for key, value in data.items():
        if isinstance(value, dict) and isinstance(value.get("cue2"), str) and value["cue2"]:
            actions.setdefault(key, {})["cue2"] = value["cue2"]
    return {"status": "cue" if primary else "cue2-only" if actions else "no-cues", "actions": actions}


def diagnose(item):
    matches = item["matches"]
    cache = item["jpVoice"]
    ships = {str(m["shipId"]) for m in matches if m.get("shipId")}
    paintings = {m["painting"] for m in matches if m.get("painting") and m["source"] != "fullDock"}
    conflict = len(ships) > 1 or len(paintings) > 1
    item["identity"] = ("conflict" if conflict else "known" if matches else
                        "metadata-only" if cache["actions"] else "unknown")
    routes = [r for row in item["viewer"] for r in row["effective"].values() if r]
    for row in item["viewer"]:
        own = next((s["voices"] for s in item["static"] if str(s["shipId"]) == row["shipId"]), None)
        row["catalogStatus"] = "absent" if own is None else "records" if own else "empty"
        row["comparison"] = {}
        for action, jp in cache["actions"].items():
            records = [v for v in own or [] if v["key"] == action]
            matches_cue = any(jp.get(k) and jp[k] == v.get(k) for v in records for k in ("cue", "cue2"))
            row["comparison"][action] = ("no-record" if not records else
                                         "matched" if matches_cue else "different-or-unspecified")
    if conflict:
        return "compare source identities"
    if any(r["file"] != "present" for r in routes):
        return "check missing files against ALR-097 audit"
    if routes:
        return "verify playback in Viewer"
    if any(v["staticFallback"]["actions"] for v in item["viewer"]):
        return "check catalog availability and paths with audit:voice-routing"
    if cache["status"] == "cue2-only":
        return "review exact cue2 with ALR-067"
    if cache["actions"]:
        return "compare JP actions with Static records before recovery"
    if any(row["catalogStatus"] == "empty" for row in item["viewer"]):
        return "check ALR-065 metadata coverage before recovery (empty Static voices)"
    return "check JP source coverage before assigning any cue"


def inspect(ids, root=ROOT):
    items = {}
    for sid in ids:
        if not re.fullmatch("[0-9]+", sid):
            raise ValueError("Expected decimal skinId")
        items[sid] = dict(skinId=sid, matches=[], viewer=[], static=[],
                          jpVoice=metadata(root / f"assets/jp-library/voices/{sid}.json"))
    sources = {}

    def read(name, default):
        path = root / "assets" / name
        try:
            value = json.loads(path.read_bytes()) if name.endswith(".json") else path.read_text("utf-8")
        except FileNotFoundError:
            sources[name] = "absent"
            return default
        sources[name] = "loaded"
        return value

    def add(source, row, **extra):
        sid = str(row.get("skinId", row.get("id")))
        if sid in items:
            fields = pick(row, "name nameJP displayName painting prefab animationPrefab folder kind "
                          "imagePath dockPortraitPath portraitPath modelAvailable isDefault")
            items[sid]["matches"].append(dict(fields, source=source,
                                              shipId=row.get("shipId", row.get("ship_group")), **extra))

    for row in read("jp-library/manifest.json", {}).get("skins", []):
        add("manifest", row)
    for row in read("alr071-ship-skin-template.json", {}).values():
        if isinstance(row, dict):
            add("template071", row)
    lua = read("alr076-current-jp-ship-skin-template.lua", "")
    for row in parse_targeted_lua_rows(lua, set(items)):
        add("template076", row)
    plan = read("alr078-jp-library-update-plan.json", {})
    if plan.get("status") == "ready":
        for row in plan_rows(plan).values():
            add("plan078", row)
    for receipt in sorted((root / "assets").glob("alr*-static-import-receipt.json")):
        for row in read(receipt.name, {}).get("records", []):
            add(receipt.name, row)
    for row in read("dock-catalog-full.json", []):
        add("fullDock", row)
    dock = [d for d in read("dock-catalog.json", []) if str(d["skinId"]) in items]
    for row in dock:
        add("dock", row)
    models = []
    for model in read("spine-catalog.json", {}).get("models", []):
        rows = [r for r in model.get("jpSkins", []) if str(r["skinId"]) in items]
        if rows:
            models.append(dict(model, jpSkins=rows))
            for row in rows:
                add("spine", row, package=model.get("folder"))
    ships = []
    for ship in read("static-skin-catalog.json", {}).get("ships", []):
        selected = [s for s in ship["skins"] if str(s["skinId"]) in items]
        if selected:
            ships.append(ship)  # Keep the entire default Skin for action inheritance.
        for skin in selected:
            add("static", dict(skin, shipId=ship["shipId"]))
            voices = [pick(v, "key cue cue2 cueField available audioPath own") for v in skin.get("voices", [])]
            items[str(skin["skinId"])]["static"].append(dict(shipId=ship["shipId"], voices=voices))

    # Full Dock painting is ship-level. Only use exact Skin keys for bundle lookup.
    for item in items.values():
        item["resources"] = {}
        item["resourceKeys"] = sorted({m[k].lower() for m in item["matches"]
                                       if m["source"] != "fullDock"
                                       for k in ("painting", "animationPrefab", "prefab") if m.get(k)})
    for name in ("alr071-hashes.csv", "alr071-hashes-painting.csv", "alr071-hashes-live2d.csv",
                 "alr071-device-spine-list.txt"):
        entries = {row[0].lower() for row in csv.reader(read(name, "").splitlines()) if row}
        prefixes = ("",) if name.endswith(".txt") else ("painting/", "paintingface/", "shipyardicon/", "live2d/")
        for item in items.values():
            hits = [prefix + key for key in item["resourceKeys"] for prefix in prefixes if prefix + key in entries]
            if hits:
                item["resources"][name] = hits

    actions = {sid: list(item["jpVoice"]["actions"]) for sid, item in items.items()}
    payload = dict(root=str(root), ships=ships, dock=dock, models=models, actions=actions)
    output = subprocess.check_output(["node", str(ROOT / "tools/skin_routes.cjs")],
                                     input=json.dumps(payload).encode())
    for row in json.loads(output):
        items[row["skinId"]]["viewer"].append(row)
    for item in items.values():
        item["next"] = diagnose(item)
    return {"sources": sources, "items": list(items.values())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["inspect"])
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--skin-id", nargs="+")
    group.add_argument("--audit", type=Path, help="Select gaps from a voice-routing audit JSON")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    ids = args.skin_id
    if args.audit:
        report = json.loads(args.audit.read_bytes())
        ids = [r["skinId"] for r in report["skins"] if r["classification"] == "no-confirmed-voice-source"
               or "unverified" in r["classification"]]
    if not (ROOT / "dist/viewer/viewer/audio.js").exists() or not (ROOT / "dist/domain/index.js").exists():
        parser.error("Run npm run build first")
    result = inspect(ids)
    if args.json:
        print(json.dumps(result))
        return
    print("Sources", result["sources"])
    for item in result["items"]:
        print(item["skinId"], item["identity"], "JP", item["jpVoice"]["status"],
              "Static voice counts", [len(s["voices"]) for s in item["static"]])
        for match in item["matches"]:
            print(" ", ascii(match))
        print(" Index hits", item["resources"])
        for row in item["viewer"]:
            print(" ", row["shipId"], row["classification"], row["package"]["index"])
            for key, route in row["effective"].items():
                print(" ", key, item["jpVoice"]["actions"].get(key), row["comparison"].get(key), "->", route)
        print("Next:", item["next"])


if __name__ == "__main__":
    main()
