"""Plan a JP library update without downloading game resources or mutating catalogs."""
from __future__ import annotations

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API_URL = "https://api.github.com/repos/AzurLaneTools/AzurLaneData/commits/main"
RAW_URL = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/{revision}/JP/ShareCfg/ship_skin_template.json"
DEFAULT_PREVIOUS = ROOT / "assets/alr071-ship-skin-template.json"
DEFAULT_OUTPUT = ROOT / "assets/alr078-jp-library-update-plan.json"
HEADERS = {"User-Agent": "ALR-078 JP library update planner", "Accept": "application/vnd.github+json"}


def fetch_bytes(url: str, opener=urllib.request.urlopen) -> bytes:
    request = urllib.request.Request(url, headers=HEADERS)
    with opener(request, timeout=30) as response:
        return response.read()


def fetch_current(opener=urllib.request.urlopen) -> tuple[dict, dict]:
    """Fetch current JP metadata and return records plus immutable source evidence."""
    api_payload = json.loads(fetch_bytes(API_URL, opener))
    revision = api_payload.get("sha")
    if not isinstance(revision, str) or len(revision) != 40:
        raise RuntimeError("JP metadata revision is missing or invalid")
    raw = fetch_bytes(RAW_URL.format(revision=revision), opener)
    payload = json.loads(raw)
    if not isinstance(payload, dict):
        raise RuntimeError("JP metadata is not an object")
    rows = [row for row in payload.values() if isinstance(row, dict) and row.get("id") is not None]
    grouped = {}
    for row in rows:
        grouped.setdefault(str(row["id"]), []).append(row)
    ambiguous = sorted(key for key, values in grouped.items() if len({canonical(value) for value in values}) > 1)
    return {key: values[0] for key, values in grouped.items()}, {
        "revision": revision,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "url": RAW_URL.format(revision=revision),
        "recordCount": len(rows),
        "ambiguousSkinIds": ambiguous,
    }


def load_snapshot(path: Path) -> dict[str, dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"snapshot is not an object: {path}")
    return {str(key): row for key, row in payload.items() if isinstance(row, dict)}


def canonical(row: dict) -> str:
    return json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def compare_snapshots(previous: dict[str, dict], current: dict[str, dict]) -> dict:
    previous_ids = set(previous)
    current_ids = set(current)
    new_skin_ids = sorted(current_ids - previous_ids, key=lambda value: (int(value) if value.isdigit() else value))
    changed_ids = sorted((current_ids & previous_ids) - {
        skin_id for skin_id in current_ids & previous_ids if canonical(current[skin_id]) == canonical(previous[skin_id])
    }, key=lambda value: (int(value) if value.isdigit() else value))
    previous_groups = {str(row.get("ship_group")) for row in previous.values() if row.get("ship_group") is not None}
    current_groups = {str(row.get("ship_group")) for row in current.values() if row.get("ship_group") is not None}
    new_groups = sorted(current_groups - previous_groups, key=lambda value: (int(value) if value.isdigit() else value))
    return {
        "newShipGroups": [{"shipId": group, "skinIds": sorted(str(row["id"]) for row in current.values() if str(row.get("ship_group")) == group)} for group in new_groups],
        "newSkins": [current[skin_id] for skin_id in new_skin_ids],
        "changedSkins": [{"skinId": skin_id, "before": previous[skin_id], "after": current[skin_id]} for skin_id in changed_ids],
        "removedSkinIds": sorted(previous_ids - current_ids, key=lambda value: (int(value) if value.isdigit() else value)),
    }


def local_index(static_path: Path, library_manifest_path: Path) -> set[tuple[str, str]]:
    result = set()
    if static_path.is_file():
        data = json.loads(static_path.read_text(encoding="utf-8"))
        for ship in data.get("ships", []):
            for skin in ship.get("skins", []):
                result.add((str(ship.get("shipId")), str(skin.get("skinId"))))
    if library_manifest_path.is_file():
        data = json.loads(library_manifest_path.read_text(encoding="utf-8"))
        for skin in data.get("skins", []):
            result.add((str(skin.get("shipId")), str(skin.get("skinId"))))
    return result


def display_path(path: Path) -> str:
    try:
        return str(path.relative_to(ROOT)).replace("\\", "/")
    except ValueError:
        return str(path)


def annotate(plan: dict, current: dict[str, dict], local: set[tuple[str, str]]) -> dict:
    for key in ("newSkins",):
        for row in plan[key]:
            pair = (str(row.get("ship_group")), str(row.get("id")))
            row["localLibraryStatus"] = "already_registered" if pair in local else "new_to_local_library"
            row["source"] = "JP ship_skin_template"
    for row in plan["changedSkins"]:
        after = row["after"]
        pair = (str(after.get("ship_group")), str(after.get("id")))
        row["localLibraryStatus"] = "already_registered" if pair in local else "absent_from_local_library"
        row["source"] = "JP ship_skin_template"
    return plan


def build_plan(previous_path: Path = DEFAULT_PREVIOUS, output_path: Path = DEFAULT_OUTPUT,
               fetcher=fetch_current, static_path: Path = ROOT / "assets/static-skin-catalog.json",
               library_manifest_path: Path = ROOT / "assets/jp-library/manifest.json") -> dict:
    previous = load_snapshot(previous_path)
    previous_plan = None
    if output_path.is_file():
        try:
            previous_plan = json.loads(output_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            previous_plan = None
    try:
        current, source = fetcher()
        if source.get("ambiguousSkinIds"):
            raise RuntimeError("ambiguous JP metadata skinIds: " + ", ".join(source["ambiguousSkinIds"]))
    except Exception as error:
        plan = {"schemaVersion": 1, "status": "source_unavailable", "error": str(error),
                "previousSnapshot": display_path(previous_path),
                "changes": {"newShipGroups": [], "newSkins": [], "changedSkins": [], "removedSkinIds": []},
                "previousPlanRetained": previous_plan}
    else:
        changes = annotate(compare_snapshots(previous, current), current,
                           local_index(static_path, library_manifest_path))
        plan = {"schemaVersion": 1, "status": "ready", "source": source,
                "previousSnapshot": display_path(previous_path),
                "counts": {"newShipGroups": len(changes["newShipGroups"]), "newSkins": len(changes["newSkins"]),
                           "changedSkins": len(changes["changedSkins"]), "removedSkinIds": len(changes["removedSkinIds"])},
                "changes": changes}
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return plan


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--previous", type=Path, default=DEFAULT_PREVIOUS)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    plan = build_plan(args.previous, args.output)
    print(json.dumps({"status": plan["status"], **plan.get("counts", {})}, ensure_ascii=False, sort_keys=True))
    return 0 if plan["status"] == "ready" else 2


if __name__ == "__main__":
    raise SystemExit(main())
