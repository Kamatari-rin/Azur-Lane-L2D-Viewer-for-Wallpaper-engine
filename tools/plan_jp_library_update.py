"""Plan JP library metadata updates without importing or downloading game resources."""
from __future__ import annotations
import argparse, hashlib, json, os, tempfile, urllib.request
from pathlib import Path
from prepare_static_skin_mvp import valid_image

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
    payload = read_json(path, "JP snapshot")
    if not isinstance(payload, dict): raise ValueError(f"snapshot is not an object: {path}")
    return {str(key): normalize_row(row) for key, row in payload.items() if isinstance(row, dict)}

def display_path(path: Path) -> str:
    try: return str(path.relative_to(ROOT)).replace("\\", "/")
    except ValueError: return str(path)

def load_baseline(path: Path, bootstrap: Path) -> tuple[dict[str, dict], dict]:
    if path.is_file():
        payload = read_json(path, "JP baseline")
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
        data = read_json(static_path, "static catalog")
        for ship in data.get("ships", []): result.update((str(ship.get("shipId")), str(skin.get("skinId"))) for skin in ship.get("skins", []))
    if library_manifest_path.is_file():
        data = read_json(library_manifest_path, "library manifest")
        result.update((str(skin.get("shipId")), str(skin.get("skinId"))) for skin in data.get("skins", []))
    return result

def read_json(path: Path, label: str):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        raise RuntimeError(f"corrupt local {label} {path}: {error}") from error

def validate_import_receipt(path: Path, current: dict[str, dict], static_path: Path) -> set[str]:
    payload = read_json(path, "import receipt")
    records = payload.get("records") if isinstance(payload, dict) else None
    if not isinstance(records, list) or not records:
        raise RuntimeError("import receipt must contain non-empty records")
    static = read_json(static_path, "static catalog")
    static_pairs = {(str(ship.get("shipId")), str(skin.get("skinId"))): skin
                    for ship in static.get("ships", []) for skin in ship.get("skins", [])}
    confirmed = set()
    errors = []
    for record in records:
        if not isinstance(record, dict):
            errors.append("receipt record is not an object"); continue
        ship_id, skin_id = str(record.get("shipId")), str(record.get("skinId"))
        key = (ship_id, skin_id); row = current.get(skin_id)
        resource = record.get("preparedResourcePath")
        if row is None or str(row.get("ship_group")) != ship_id: errors.append(f"{ship_id}/{skin_id}: not an exact current JP record")
        if key not in static_pairs: errors.append(f"{ship_id}/{skin_id}: absent from static catalog")
        catalog_path = static_pairs.get(key, {}).get("imagePath")
        if not isinstance(catalog_path, str) or not catalog_path: errors.append(f"{ship_id}/{skin_id}: static catalog imagePath is missing")
        if not isinstance(resource, str) or not resource: errors.append(f"{ship_id}/{skin_id}: missing preparedResourcePath")
        else:
            resource_path = (ROOT / resource).resolve() if not Path(resource).is_absolute() else Path(resource).resolve()
            if not resource_path.is_file(): errors.append(f"{ship_id}/{skin_id}: prepared resource is absent")
            if catalog_path and resource.replace("\\", "/") != str(catalog_path).replace("\\", "/"):
                catalog_resolved = (ROOT / catalog_path).resolve()
                if resource_path != catalog_resolved: errors.append(f"{ship_id}/{skin_id}: receipt resource does not match catalog imagePath")
            try:
                if not valid_image(resource_path.read_bytes()): errors.append(f"{ship_id}/{skin_id}: prepared resource is not a valid PNG")
            except OSError as error: errors.append(f"{ship_id}/{skin_id}: cannot read prepared resource: {error}")
        if not errors or not any(item.startswith(f"{ship_id}/{skin_id}:") for item in errors): confirmed.add(skin_id)
    if errors: raise RuntimeError("invalid import receipt: " + "; ".join(errors))
    return confirmed

def atomic_write(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as stream: json.dump(payload, stream, ensure_ascii=False, indent=2); stream.write("\n")
        os.replace(temp_name, path)
    finally:
        if os.path.exists(temp_name): os.remove(temp_name)

def annotate(changes: dict, local: set[tuple[str, str]]) -> dict:
    for row in changes["newSkins"]:
        row["localLibraryStatus"] = "already_registered" if (str(row.get("ship_group")), str(row.get("id"))) in local else "new_to_local_library"; row["source"] = "JP ship_skin_template"
    for row in changes["changedSkins"]:
        after = row["after"]; row["localLibraryStatus"] = "already_registered" if (str(after.get("ship_group")), str(after.get("id"))) in local else "absent_from_local_library"; row["source"] = "JP ship_skin_template"
    return changes

def old_missing_inventory(baseline: dict[str, dict], dock_path: Path, local: set[tuple[str, str]]) -> list[dict]:
    dock = {str(row["shipId"]) for row in read_json(dock_path, "Dock catalog")}
    return [{"shipId": str(row.get("ship_group")), "skinId": skin_id, "painting": row.get("painting"), "localLibraryStatus": "absent_from_local_library"} for skin_id, row in sorted(baseline.items(), key=lambda item: id_sort_key(item[0])) if str(row.get("ship_group")) in dock and (str(row.get("ship_group")), skin_id) not in local]

def build_plan(previous_path: Path = DEFAULT_PREVIOUS, output_path: Path = DEFAULT_OUTPUT, fetcher=fetch_lua_current, static_path: Path = ROOT / "assets/static-skin-catalog.json", library_manifest_path: Path = ROOT / "assets/jp-library/manifest.json", baseline_path: Path = DEFAULT_BASELINE, dock_path: Path = ROOT / "assets/dock-catalog-full.json", source_file: Path | None = None, accept: bool = False, import_receipt_path: Path | None = None, error_path: Path = DEFAULT_ERROR, dock_metadata_path: Path = ROOT / "assets/dock-source/ships-JP.json") -> dict:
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
    dock_metadata = {str(row.get("groupId")): row for row in read_json(dock_metadata_path, "Dock metadata").get("ships", [])}
    for group in changes["newShipGroups"]:
        group["dockVerification"] = "verified" if group["shipId"] in dock_metadata else "unverified"
    if accept:
        if import_receipt_path is None: raise RuntimeError("--accept requires --import-receipt from the importer")
        confirmed = validate_import_receipt(import_receipt_path, current, static_path)
        pending = {str(row.get("id")) for row in changes["newSkins"]} | {str(row["skinId"]) for row in changes["changedSkins"]}
        if not confirmed <= pending: raise RuntimeError("import receipt includes no longer-pending skinIds: " + ", ".join(sorted(confirmed - pending, key=id_sort_key)))
    plan = {"schemaVersion": 2, "status": "ready", "source": source, "baseline": baseline_source, "counts": {key: len(value) for key, value in changes.items()}, "changes": changes, "oldJpSkinsMissingFromLocalLibrary": old_missing_inventory(baseline, dock_path, local)}
    if accept:
        promoted = dict(baseline)
        promoted.update({skin_id: current[skin_id] for skin_id in confirmed})
        baseline_payload = {"schemaVersion": 1, "source": source, "importReceipt": display_path(import_receipt_path), "records": promoted}
        old_baseline = baseline_path.read_bytes() if baseline_path.is_file() else None
        old_plan = output_path.read_bytes() if output_path.is_file() else None
        try:
            atomic_write(baseline_path, baseline_payload)
            atomic_write(output_path, plan)
        except Exception:
            if old_baseline is None: baseline_path.unlink(missing_ok=True)
            else: baseline_path.write_bytes(old_baseline)
            if old_plan is None: output_path.unlink(missing_ok=True)
            else: output_path.write_bytes(old_plan)
            raise
    else:
        atomic_write(output_path, plan)
    return plan

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__); parser.add_argument("--previous", type=Path, default=DEFAULT_PREVIOUS); parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE); parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT); parser.add_argument("--error-output", type=Path, default=DEFAULT_ERROR); parser.add_argument("--source-file", type=Path); parser.add_argument("--accept", action="store_true", help="promote only validated prepared records"); parser.add_argument("--import-receipt", type=Path, help="JSON receipt with preparedResourcePath for each imported record"); args = parser.parse_args()
    plan = build_plan(args.previous, args.output, baseline_path=args.baseline, source_file=args.source_file, accept=args.accept, import_receipt_path=args.import_receipt, error_path=args.error_output); print(json.dumps({"status": plan["status"], **plan.get("counts", {})}, ensure_ascii=False, sort_keys=True)); return 0 if plan["status"] == "ready" else 2

if __name__ == "__main__": raise SystemExit(main())
