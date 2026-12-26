"""Offline inspect, JP voice and compact portrait operations (build Viewer first)."""
import argparse
import csv
import json
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from alr065_prepare_jp import lookup_metadata, read_voice_cache, validate_skin_id
from prepare_static_skin_mvp import parse_targeted_lua_rows, voice_records
from tools.import_jp_static_incremental import plan_rows


def pick(row, fields):
    return {key: row[key] for key in fields.split() if key in row}


def metadata(path):
    try:
        data, _ = read_voice_cache(path)
    except FileNotFoundError:
        return {"status": "missing" if path.parent.is_dir() else "cache-absent", "actions": {}}
    except (ValueError, OSError):
        return {"status": "invalid", "actions": {}}
    return voice_actions(data)


def voice_actions(data):
    actions = {v["key"]: pick(v, "cue own") for v in voice_records(data)}
    primary = bool(actions)
    for key, value in data.items():
        if "cue2" in value:
            actions.setdefault(key, pick(value, "own"))["cue2"] = value["cue2"]
    return {"status": "cue" if primary else "cue2-only" if actions else "no-cues", "actions": actions}


def audit_pairs(report):
    return list(dict.fromkeys(
        (str(row["shipId"]), str(row["skinId"])) for row in report["skins"]
        if row["classification"] == "no-confirmed-voice-source" or "unverified" in row["classification"]
    ))


def voice_metadata(skin_id, *, refresh=False, root=ROOT):
    result = lookup_metadata(skin_id, refresh=refresh, library=root / "assets/jp-library")
    if "data" in result:
        result["jpVoice"] = voice_actions(result["data"])
    if result["cacheAfter"] == "valid":
        result["effectiveCache"] = metadata(root / f"assets/jp-library/voices/{result['skinId']}.json")
    return result


def recovery_candidates(items, audit):
    """Group exact JP references, without assigning a stream or assuming catalog eligibility."""
    candidates = {}
    for row in items:
        for action, value in row.get("effectiveCache", {}).get("actions", {}).items():
            for field in ("cue", "cue2"):
                if field in value:
                    entry = candidates.setdefault(value[field], {"references": [], "auditFiles": []})
                    entry["references"].append(dict(shipId=row["shipId"], skinId=row["skinId"],
                                                    action=action, field=field))
    for skin in audit["skins"]:
        for route in skin.get("staticFallback", {}).get("actions", []):
            cue = route.get("cue")
            path = route.get("path")
            if cue not in candidates or route.get("fileStatus") != "present":
                continue
            files = candidates[cue]["auditFiles"]
            stem = f"assets/static-skins/audio/{cue}"
            if path in (stem + ".ogg", stem + ".wav") and path not in files:
                files.append(path)
    return candidates


def metadata_batch(ids=None, *, audit=None, refresh=False, root=ROOT):
    if isinstance(ids, str):
        ids = [ids]
    if (ids is None) == (audit is None):
        raise ValueError("Supply either ids or audit")
    pairs = audit_pairs(audit) if audit is not None else [(None, str(sid)) for sid in ids]
    unique = dict.fromkeys(validate_skin_id(sid) for _, sid in pairs)
    spine = {(str(row["shipId"]), str(row["skinId"])) for row in (audit or {}).get("skins", [])
             if row["classification"] == "spine-package-no-cubism-index-static-unverified"}

    def fetch(sid):
        result = voice_metadata(sid, refresh=refresh, root=root)
        result.pop("data", None)  # Keep raw text in the cache only.
        return result

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = dict(zip(unique, pool.map(fetch, unique)))
    items = []
    for ship, sid in dict.fromkeys(pairs):
        row = dict(results[sid], shipId=ship)
        actions = row.get("effectiveCache", {}).get("actions", {})
        row["primary"] = sum("cue" in v for v in actions.values())
        row["alternate"] = sum("cue2" in v for v in actions.values())
        row["needsStaticRegistration"] = (ship, sid) in spine if audit is not None else None
        row["next"] = ("resolve-lookup" if row["cacheAfter"] != "valid" else
                       "verify-exact-cues" if actions else "check-metadata-source")
        items.append(row)
    summary = dict(identities=len(items), uniqueIds=len(unique),
                   cacheBefore=sum(r["cacheBefore"] == "valid" for r in results.values()),
                   cacheAfter=sum(r["cacheAfter"] == "valid" for r in results.values()),
                   statuses=Counter(r["status"] for r in items),
                   coverage=Counter(r.get("effectiveCache", {}).get("status", "unknown") for r in items),
                   primary=sum(r["primary"] for r in items), alternate=sum(r["alternate"] for r in items),
                   spineOnly=sum(bool(r["needsStaticRegistration"]) for r in items))
    report = dict(summary=summary, items=items)
    if audit is not None:
        candidates = recovery_candidates(items, audit)
        report["candidates"] = candidates
        summary.update(uniqueCues=len(candidates),
                       withAuditFile=sum(bool(entry["auditFiles"]) for entry in candidates.values()))
    return report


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


def inspect(ids, root=ROOT, *, identities_only=False):
    items = {}
    for sid in ids:
        sid = validate_skin_id(sid)
        items[sid] = dict(skinId=sid, matches=[], viewer=[], static=[],
                          jpVoice=None if identities_only else metadata(root / f"assets/jp-library/voices/{sid}.json"))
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
        for row in model.get("jpSkins", []):
            if row.get("legacyJP"):
                add("spineAlias", row["legacyJP"], canonicalShipId=row["shipId"],
                    canonicalSkinId=row["skinId"], package=model.get("folder"))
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

    if identities_only:
        return items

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


def voice_recover(ids=None, *, audit=None, ship_id=None, root=ROOT, apply=False, adb=None,
                  serial=None, cli="vgmstream-cli", online=False, expected_hash=None):
    from contextlib import nullcontext
    from tools import voice_recovery as recovery
    root = Path(root).resolve()
    if (ids is None) == (audit is None) or (audit is not None and ship_id is not None):
        raise ValueError("Use ids with optional ship_id, or audit")
    if isinstance(ids, str):
        ids = [ids]
    pairs = audit_pairs(audit) if audit is not None else []
    selected = list(dict.fromkeys(validate_skin_id(s) for s in (
        ids if audit is None else [sid for _, sid in pairs])))
    assets = root / "assets"
    path = assets / "static-skin-catalog.json"
    with recovery.transactions.ProcessLock(assets / "alr-static-import.lock") if apply else nullcontext():
        receipt = root / recovery.CACHE / "receipt.json"
        if apply:
            if any(assets.glob("*.json.pending")) or (assets / "alr101-portraits/receipt.json.pending").exists():
                raise RuntimeError("pending Static transaction")
            recovery.transactions.recover_pending_transaction(receipt, path)
        before = recovery.sha(path.read_bytes())
        if expected_hash and before != expected_hash:
            raise RuntimeError("stale plan")
        evidence = {i["skinId"]: i for i in inspect(selected, root)["items"]}
        if audit is None:
            for sid in selected:
                matches = [r for r in evidence[sid]["viewer"]
                           if ship_id is None or r["shipId"] == str(ship_id)]
                if len(matches) != 1:
                    raise ValueError(f"Unknown or ambiguous Skin {sid}, specify --ship-id")
                pairs.append((matches[0]["shipId"], sid))
        return recovery.run(root, pairs, evidence, before, apply=apply, adb=adb, serial=serial,
                            cli=cli, online=online)


def portrait_extract(ids=None, *, audit=None, all_skins=False, **options):
    from tools.skin_portraits import run
    if sum((ids is not None, audit is not None, all_skins)) != 1:
        raise ValueError("Select IDs, a resource audit or all_skins=True")
    return run(inspect=inspect, ids=ids, audit=audit, **options)


def portrait_install(ids, files, *, provenance, **options):
    from tools.skin_portraits import run
    if files is None:
        raise ValueError("portrait file required")
    return run(inspect=inspect, ids=ids, files=files, provenance=provenance, **options)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    portraits = commands.add_parser("portrait").add_subparsers(dest="operation", required=True)
    extract = portraits.add_parser("extract")
    selected = extract.add_mutually_exclusive_group(required=True)
    selected.add_argument("--skin-id", nargs="+")
    selected.add_argument("--audit", type=Path)
    selected.add_argument("--all", action="store_true")
    extract.add_argument("--online", action="store_true")
    extract.add_argument("--adb-path")
    extract.add_argument("--serial")
    install = portraits.add_parser("install")
    install.add_argument("--skin-id", nargs="+", required=True)
    install.add_argument("--file", type=Path, nargs="+", required=True)
    install.add_argument("--provenance", required=True)
    for command in (extract, install):
        mode = command.add_mutually_exclusive_group()
        mode.add_argument("--plan", action="store_true", help="Read-only (default)")
        mode.add_argument("--apply", action="store_true")
        command.add_argument("--ship-id")
        command.add_argument("--expected-hash")
        command.add_argument("--json", action="store_true")
    offline = commands.add_parser("inspect")
    operations = commands.add_parser("voice").add_subparsers(dest="operation", required=True)
    voice = operations.add_parser("metadata")
    recover = operations.add_parser("recover")
    mode = recover.add_mutually_exclusive_group()
    mode.add_argument("--plan", action="store_true", help="Read-only (default)")
    mode.add_argument("--apply", action="store_true")
    recover.add_argument("--online", action="store_true", help="Try exact Nagami OGG before banks")
    recover.add_argument("--ship-id")
    recover.add_argument("--expected-hash")
    recover.add_argument("--adb-path")
    recover.add_argument("--serial")
    recover.add_argument("--vgmstream", default="vgmstream-cli")
    voice.add_argument("--refresh", action="store_true")
    for command in (offline, voice, recover):
        group = command.add_mutually_exclusive_group(required=True)
        group.add_argument("--skin-id", nargs="+")
        group.add_argument("--audit", type=Path, help="Select gaps from a voice-routing audit JSON")
        command.add_argument("--json", action="store_true")
    args = parser.parse_args()
    report = json.loads(args.audit.read_bytes()) if getattr(args, "audit", None) else None
    if args.command == "portrait":
        options = dict(ship_id=args.ship_id, apply=args.apply, expected_hash=args.expected_hash)
        try:
            if args.operation == "install":
                result = portrait_install(args.skin_id, args.file, provenance=args.provenance, **options)
            else:
                result = portrait_extract(args.skin_id, audit=report, all_skins=args.all,
                                          online=args.online, adb=args.adb_path, serial=args.serial, **options)
        except (ValueError, RuntimeError, OSError) as exc:
            parser.error(str(exc))
        if args.apply:
            from prepare_static_skin_mvp import atomic_write
            atomic_write(ROOT / "reports/skin-ops-portraits.json", json.dumps(result, indent=2).encode())
        print(json.dumps(result if args.json else result["summary"]))
        return
    if args.command == "voice" and args.operation == "recover":
        try:
            result = voice_recover(args.skin_id, audit=report, ship_id=args.ship_id, apply=args.apply,
                                   adb=args.adb_path, serial=args.serial, cli=args.vgmstream,
                                   online=args.online, expected_hash=args.expected_hash)
        except (ValueError, RuntimeError, OSError) as exc:
            parser.error(str(exc))
        if args.apply:
            from prepare_static_skin_mvp import atomic_write
            atomic_write(ROOT / "reports/skin-ops-recovery.json", json.dumps(result, indent=2).encode())
        print(json.dumps(result if args.json else result["summary"]))
        return
    if args.command == "voice":
        try:
            result = metadata_batch(args.skin_id, audit=report, refresh=args.refresh)
        except ValueError as exc:
            parser.error(str(exc))
        if args.json:
            print(json.dumps(result))
        else:
            for row in result["items"]:
                print(row["shipId"] or "-", row["skinId"], row["status"],
                      row.get("jpVoice", {}).get("status", "-"),
                      "cache", row.get("effectiveCache", {}).get("status", "-"), row["primary"], row["alternate"], row["url"])
            print(json.dumps(result["summary"]))
        return
    ids = args.skin_id if report is None else [sid for _, sid in audit_pairs(report)]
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
