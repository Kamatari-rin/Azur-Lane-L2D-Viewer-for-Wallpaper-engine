"""Plan JP library metadata updates without importing or downloading game resources."""
from __future__ import annotations
import argparse, hashlib, json, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_URL = "https://api.github.com/repos/AzurLaneTools/AzurLaneData/commits/main"
RAW_URL = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/{revision}/JP/ShareCfg/ship_skin_template.json"
DEFAULT_PREVIOUS = ROOT / "assets/alr071-ship-skin-template.json"
DEFAULT_BASELINE = ROOT / "assets/alr078-jp-library-baseline.json"
DEFAULT_OUTPUT = ROOT / "assets/alr078-jp-library-update-plan.json"
DEFAULT_ERROR = ROOT / "assets/alr078-jp-library-update-plan.error.json"
HEADERS = {"User-Agent": "ALR-078 JP library update planner", "Accept": "application/vnd.github+json"}
LUA_API_URL = "https://api.github.com/repos/AzurLaneTools/AzurLaneLuaScripts/commits/main"
LUA_RAW_URL = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneLuaScripts/{revision}/JP/sharecfgdata/ship_skin_template.lua"

def id_sort_key(value: str) -> tuple[int, object]:
    return (0, int(value)) if value.isdigit() else (1, value)

def canonical(row: dict) -> str:
    return json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

def normalize_row(row: dict) -> dict:
    # Lua table-valued l2d_animations is not represented by the targeted parser.
    # Compare scalar identity and rendering metadata that both sources expose.
    fields = ("id", "ship_group", "group_index", "name", "painting", "prefab", "skin_type", "spine_use_live2d")
    return {field: row.get(field) for field in fields}

def _ambiguous_ids(rows: list[dict]) -> list[str]:
    grouped = {}
    for row in rows: grouped.setdefault(str(row["id"]), []).append(row)
    return sorted((key for key, values in grouped.items() if len({canonical(value) for value in values}) > 1), key=id_sort_key)

def _index_rows(rows: list[dict]) -> dict[str, dict]:
    return {str(row["id"]): row for row in rows}

def fetch_bytes(url: str, opener=urllib.request.urlopen) -> bytes:
    request = urllib.request.Request(url, headers=HEADERS)
    with opener(request, timeout=30) as response: return response.read()

def fetch_current(opener=urllib.request.urlopen) -> tuple[dict, dict]:
    api_payload = json.loads(fetch_bytes(API_URL, opener)); revision = api_payload.get("sha")
    if not isinstance(revision, str) or len(revision) != 40: raise RuntimeError("JP metadata revision is missing or invalid")
    url = RAW_URL.format(revision=revision); raw = fetch_bytes(url, opener); payload = json.loads(raw)
    if not isinstance(payload, dict): raise RuntimeError("JP metadata is not an object")
    rows = [row for row in payload.values() if isinstance(row, dict) and row.get("id") is not None]
    return _index_rows(rows), {"mode": "network", "revision": revision, "sha256": hashlib.sha256(raw).hexdigest(), "url": url, "recordCount": len(rows), "ambiguousSkinIds": _ambiguous_ids(rows)}

def fetch_lua_current(opener=urllib.request.urlopen) -> tuple[dict, dict]:
    from audit_jp_default_skins import parse_jp_rows
    api = json.loads(fetch_bytes(LUA_API_URL, opener)); revision = api.get("sha")
    if not isinstance(revision, str) or len(revision) != 40: raise RuntimeError("JP Lua revision is missing or invalid")
    url = LUA_RAW_URL.format(revision=revision); raw = fetch_bytes(url, opener)
    rows = [normalize_row(row) for row in parse_jp_rows(raw.decode("utf-8"))]
    return _index_rows(rows), {"mode": "lua-network", "revision": revision, "sha256": hashlib.sha256(raw).hexdigest(), "url": url, "recordCount": len(rows), "ambiguousSkinIds": _ambiguous_ids(rows)}

def load_source_file(path: Path) -> tuple[dict, dict]:
    raw = path.read_bytes()
    if path.suffix.lower() == ".lua":
        from tools.audit_jp_default_skins import parse_jp_rows
        rows = [normalize_row(row) for row in parse_jp_rows(raw.decode("utf-8"))]
        return _index_rows(rows), {"mode": "lua-source-file", "path": str(path), "sha256": hashlib.sha256(raw).hexdigest(), "recordCount": len(rows), "ambiguousSkinIds": _ambiguous_ids(rows)}
    payload = json.loads(raw)
    source = {"mode": "source-file", "path": str(path), "sha256": hashlib.sha256(raw).hexdigest()}
    if isinstance(payload, dict) and isinstance(payload.get("records"), dict): source.update(payload.get("source") or {}); payload = payload["records"]
    if not isinstance(payload, dict): raise RuntimeError("source file must contain a metadata object or {records: {...}}")
    rows = [normalize_row(row) for row in payload.values() if isinstance(row, dict) and row.get("id") is not None]
    return _index_rows(rows), {**source, "recordCount": len(rows), "ambiguousSkinIds": _ambiguous_ids(rows)}

def load_snapshot(path: Path) -> dict[str, dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict): raise ValueError(f"snapshot is not an object: {path}")
    return {str(key): normalize_row(row) for key, row in payload.items() if isinstance(row, dict)}

def display_path(path: Path) -> str:
    try: return str(path.relative_to(ROOT)).replace("\\", "/")
    except ValueError: return str(path)

def load_baseline(path: Path, bootstrap: Path) -> tuple[dict[str, dict], dict]:
    if path.is_file():
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict) or not isinstance(payload.get("records"), dict): raise ValueError(f"baseline is not a valid snapshot: {path}")
        return {str(key): normalize_row(row) for key, row in payload["records"].items() if isinstance(row, dict)}, payload.get("source", {})
    return load_snapshot(bootstrap), {"mode": "bootstrap", "path": display_path(bootstrap)}

def compare_snapshots(previous: dict[str, dict], current: dict[str, dict]) -> dict:
    previous_ids, current_ids = set(previous), set(current); shared = previous_ids & current_ids
    new_ids = sorted(current_ids - previous_ids, key=id_sort_key)
    changed_ids = sorted((skin_id for skin_id in shared if canonical(current[skin_id]) != canonical(previous[skin_id])), key=id_sort_key)
    previous_groups = {str(row.get("ship_group")) for row in previous.values() if row.get("ship_group") is not None}; current_groups = {str(row.get("ship_group")) for row in current.values() if row.get("ship_group") is not None}
    new_groups = sorted(current_groups - previous_groups, key=id_sort_key)
    return {"newShipGroups": [{"shipId": group, "skinIds": sorted((str(row["id"]) for row in current.values() if str(row.get("ship_group")) == group), key=id_sort_key)} for group in new_groups], "newSkins": [current[skin_id] for skin_id in new_ids], "changedSkins": [{"skinId": skin_id, "before": previous[skin_id], "after": current[skin_id]} for skin_id in changed_ids], "removedSkinIds": sorted(previous_ids - current_ids, key=id_sort_key)}

def local_index(static_path: Path, library_manifest_path: Path) -> set[tuple[str, str]]:
    result = set()
    if static_path.is_file():
        data = json.loads(static_path.read_text(encoding="utf-8"))
        for ship in data.get("ships", []): result.update((str(ship.get("shipId")), str(skin.get("skinId"))) for skin in ship.get("skins", []))
    if library_manifest_path.is_file():
        data = json.loads(library_manifest_path.read_text(encoding="utf-8"))
        result.update((str(skin.get("shipId")), str(skin.get("skinId"))) for skin in data.get("skins", []))
    return result

def annotate(changes: dict, local: set[tuple[str, str]]) -> dict:
    for row in changes["newSkins"]:
        row["localLibraryStatus"] = "already_registered" if (str(row.get("ship_group")), str(row.get("id"))) in local else "new_to_local_library"; row["source"] = "JP ship_skin_template"
    for row in changes["changedSkins"]:
        after = row["after"]; row["localLibraryStatus"] = "already_registered" if (str(after.get("ship_group")), str(after.get("id"))) in local else "absent_from_local_library"; row["source"] = "JP ship_skin_template"
    return changes

def old_missing_inventory(baseline: dict[str, dict], dock_path: Path, local: set[tuple[str, str]]) -> list[dict]:
    dock = {str(row["shipId"]) for row in json.loads(dock_path.read_text(encoding="utf-8"))}
    return [{"shipId": str(row.get("ship_group")), "skinId": skin_id, "painting": row.get("painting"), "localLibraryStatus": "absent_from_local_library"} for skin_id, row in sorted(baseline.items(), key=lambda item: id_sort_key(item[0])) if str(row.get("ship_group")) in dock and (str(row.get("ship_group")), skin_id) not in local]

def imported_ids(path: Path) -> set[str]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    values = payload.get("skinIds") if isinstance(payload, dict) else payload
    if not isinstance(values, list) or not all(isinstance(value, (str, int)) for value in values):
        raise RuntimeError("import confirmation must be a JSON array or {skinIds: [...]} object")
    return {str(value) for value in values}

def build_plan(previous_path: Path = DEFAULT_PREVIOUS, output_path: Path = DEFAULT_OUTPUT, fetcher=fetch_lua_current, static_path: Path = ROOT / "assets/static-skin-catalog.json", library_manifest_path: Path = ROOT / "assets/jp-library/manifest.json", baseline_path: Path = DEFAULT_BASELINE, dock_path: Path = ROOT / "assets/dock-catalog-full.json", source_file: Path | None = None, accept: bool = False, imported_ids_path: Path | None = None, error_path: Path = DEFAULT_ERROR) -> dict:
    baseline, baseline_source = load_baseline(baseline_path, previous_path); local = local_index(static_path, library_manifest_path)
    previous_plan = None
    if output_path.is_file():
        try: previous_plan = json.loads(output_path.read_text(encoding="utf-8"))
        except (OSError, ValueError): pass
    try:
        current, source = load_source_file(source_file) if source_file else fetcher()
        current = {str(key): normalize_row(row) for key, row in current.items()}
        if source.get("ambiguousSkinIds"): raise RuntimeError("ambiguous JP metadata skinIds: " + ", ".join(source["ambiguousSkinIds"]))
    except Exception as error:
        error_payload = {"status": "source_unavailable", "error": str(error), "baseline": display_path(baseline_path)}; error_path.parent.mkdir(parents=True, exist_ok=True); error_path.write_text(json.dumps(error_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return {"status": "source_unavailable", "error": str(error), "planPreserved": output_path.is_file(),
                "changes": {"newShipGroups": [], "newSkins": [], "changedSkins": [], "removedSkinIds": []},
                "previousPlanRetained": previous_plan}
    changes = annotate(compare_snapshots(baseline, current), local)
    plan = {"schemaVersion": 2, "status": "ready", "source": source, "baseline": baseline_source, "counts": {key: len(value) for key, value in changes.items()}, "changes": changes, "oldJpSkinsMissingFromLocalLibrary": old_missing_inventory(baseline, dock_path, local)}
    output_path.parent.mkdir(parents=True, exist_ok=True); output_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if accept:
        if imported_ids_path is None:
            raise RuntimeError("--accept requires --imported-ids confirmation")
        confirmed = imported_ids(imported_ids_path)
        unknown = confirmed - set(current)
        if unknown: raise RuntimeError("import confirmation contains unknown skinIds: " + ", ".join(sorted(unknown, key=id_sort_key)))
        promoted = dict(baseline)
        promoted.update({skin_id: current[skin_id] for skin_id in confirmed})
        baseline_path.parent.mkdir(parents=True, exist_ok=True)
        baseline_path.write_text(json.dumps({"schemaVersion": 1, "source": source, "importConfirmation": display_path(imported_ids_path), "records": promoted}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return plan

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__); parser.add_argument("--previous", type=Path, default=DEFAULT_PREVIOUS); parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE); parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT); parser.add_argument("--error-output", type=Path, default=DEFAULT_ERROR); parser.add_argument("--source-file", type=Path); parser.add_argument("--accept", action="store_true", help="promote only explicitly confirmed imported skinIds"); parser.add_argument("--imported-ids", type=Path, help="JSON array or {skinIds: [...]} confirmation from the importer"); args = parser.parse_args()
    plan = build_plan(args.previous, args.output, baseline_path=args.baseline, source_file=args.source_file, accept=args.accept, imported_ids_path=args.imported_ids, error_path=args.error_output); print(json.dumps({"status": plan["status"], **plan.get("counts", {})}, ensure_ascii=False, sort_keys=True)); return 0 if plan["status"] == "ready" else 2

if __name__ == "__main__": raise SystemExit(main())
