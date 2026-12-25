"""Reproducible, read-only ALR-076 JP default skin audit."""
from __future__ import annotations

import argparse
import csv
import json
import re
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_LUA = ROOT / "assets" / "alr076-current-jp-ship-skin-template.lua"
DEFAULT_PAINTING_MANIFEST = ROOT / "assets" / "alr071-hashes-painting.csv"
STATIC_FALLBACK_SKIN_IDS = {
    "101170", "201210", "301050", "301160", "312010", "317020", "401230",
}


def _field(block: str, name: str):
    match = re.search(r'^\s*' + re.escape(name) + r'\s*=\s*(?:"((?:\\.|[^"])*)"|(-?\d+))\s*,?\s*$', block, re.M)
    if not match:
        return None
    return match.group(1).replace('\\"', '"') if match.group(1) is not None else int(match.group(2))


def parse_jp_rows(source: str) -> list[dict]:
    rows = []
    pattern = re.compile(r"_G\.pg\.base\.ship_skin_template\[(\d+)\]\s*=\s*\{(.*?)(?=\n\})", re.S)
    for match in pattern.finditer(source):
        row = {"id": int(match.group(1))}
        row.update({name: _field(match.group(2), name) for name in (
            "ship_group", "group_index", "name", "painting", "prefab", "skin_type",
            "l2d_animations", "spine_use_live2d")})
        if row["ship_group"] is not None:
            rows.append(row)
    return rows


def base_skin(rows: list[dict], ship_id: str) -> tuple[dict | None, list[dict]]:
    matches = [row for row in rows if str(row.get("ship_group")) == str(ship_id)
               and row.get("group_index") == 0]
    return (matches[0] if len(matches) == 1 else None), matches


def classify_ship(metadata: dict | None, jp_rows: list[dict]) -> tuple[str, str]:
    """Classify only when JP Dock metadata fields agree."""
    if not metadata:
        return "unknown", "JP Dock category metadata is absent"
    handbook = metadata.get("handbookType")
    nationality = metadata.get("nationality")
    sources = set(metadata.get("sources") or [])
    names = [str(row.get("name") or "") for row in jp_rows]
    meta_marker = any("META" in name.upper() for name in names)
    if handbook == 2:
        if "RESEARCH" in sources:
            return "PR/DR", "handbookType=2 and sources contains RESEARCH"
        return "unknown", "handbookType=2 conflicts with missing RESEARCH source"
    if handbook == 3:
        if nationality == 97:
            return "META", "handbookType=3 and nationality=97"
        return "unknown", "handbookType=3 conflicts with nationality metadata"
    if handbook == 1:
        if nationality is None:
            return "unknown", "collaboration handbookType lacks nationality metadata"
        return "collaboration", "handbookType=1 with explicit collaboration nationality"
    if handbook == 0 and not meta_marker:
        return "ordinary", "handbookType=0 and no conflicting JP category marker"
    return "unknown", "JP category metadata does not identify a single category"


def read_painting_manifest(path: Path) -> set[str]:
    result = set()
    if path.is_file():
        with path.open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.reader(stream):
                if row and row[0].startswith("painting/"):
                    result.add(row[0][len("painting/"):].casefold())
    return result


def check_painting_http(painting: str, timeout: float = 15.0) -> dict:
    """Confirm the remote PNG with a small ranged request, without downloading it."""
    url = f"https://azlassets.nagami.moe/JP/painting/{painting}.png"
    request = urllib.request.Request(url, headers={"Range": "bytes=0-32", "User-Agent": "ALR-076 audit"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            sample = response.read(33)
            return {"checked": True, "available": response.status in {200, 206} and sample.startswith(b"\x89PNG\r\n\x1a\n"), "status": response.status}
    except (OSError, urllib.error.URLError, ValueError) as error:
        return {"checked": True, "available": False, "status": None, "error": str(error)}


def audit(*, lua_path: Path = DEFAULT_LUA, static_path: Path = ROOT / "assets/static-skin-catalog.json",
          dock_path: Path = ROOT / "assets/dock-catalog.json",
          full_path: Path = ROOT / "assets/dock-catalog-full.json",
          metadata_path: Path = ROOT / "assets/dock-source/ships-JP.json",
          spine_path: Path = ROOT / "assets/spine-catalog.json",
          painting_manifest_path: Path = DEFAULT_PAINTING_MANIFEST,
          output_path: Path = ROOT / "assets/alr076-default-skin-audit.json",
          http_checker=check_painting_http) -> dict:
    rows = parse_jp_rows(lua_path.read_text(encoding="utf-8"))
    static = json.loads(static_path.read_text(encoding="utf-8"))
    dock = json.loads(dock_path.read_text(encoding="utf-8"))
    full = json.loads(full_path.read_text(encoding="utf-8"))
    metadata_rows = json.loads(metadata_path.read_text(encoding="utf-8"))["ships"]
    metadata = {str(row["groupId"]): row for row in metadata_rows}
    static_by_ship = {str(row["shipId"]): row for row in static.get("ships", [])}
    dynamic_ids = {str(row.get("skinId")) for row in dock if row.get("mode") in {"live2d", "dual", "spine"}}
    spine = json.loads(spine_path.read_text(encoding="utf-8"))
    dynamic_ids.update(str(skin.get("skinId")) for model in spine.get("models", [])
                       for skin in model.get("jpSkins", []) if skin.get("skinId") is not None)
    manifest = read_painting_manifest(painting_manifest_path)
    full_ship_ids = {str(row["shipId"]) for row in full}
    paintings = {row.get("painting") for row in rows
                 if row.get("painting") and str(row.get("ship_group")) in full_ship_ids
                 and row.get("group_index") == 0}
    with ThreadPoolExecutor(max_workers=16) as executor:
        checked = executor.map(http_checker, sorted(paintings))
        http_results = dict(zip(sorted(paintings), checked))
    records = []
    for dock_row in full:
        ship_id = str(dock_row["shipId"])
        base, matches = base_skin(rows, ship_id)
        ship_static = static_by_ship.get(ship_id, {})
        skins = {str(skin["skinId"]): skin for skin in ship_static.get("skins", [])}
        base_id = str(base["id"]) if base else None
        static_row = skins.get(base_id)
        painting = base.get("painting") if base else None
        image_path = ROOT / "assets/static-skins/images" / f"{painting}.png" if painting else None
        local_painting = bool(image_path and image_path.is_file())
        source_available = bool(painting and (local_painting or painting.casefold() in manifest))
        http_result = http_results.get(painting, {"checked": False, "available": False, "status": None}) if painting else {"checked": False, "available": False, "status": None}
        dynamic = bool(base_id and (base_id in dynamic_ids or (static_row and static_row.get("kind") not in {None, "static"})))
        static_fallback = bool(base_id in STATIC_FALLBACK_SKIN_IDS and static_row and local_painting)
        category, category_reason = classify_ship(metadata.get(ship_id), [r for r in rows if str(r.get("ship_group")) == ship_id])
        if not base or len(matches) != 1:
            status = "unknown"
            status_reason = "JP base row is absent" if not matches else "multiple JP rows have group_index=0"
        elif not static_row:
            status = "missing_base_skin_record"
            status_reason = "single confirmed JP base row is absent from static catalog"
        elif dynamic and static_row.get("kind") != "static" and not static_fallback:
            status = "dynamic_without_static"
            status_reason = "confirmed base row is registered with Dynamic kind"
        elif not local_painting:
            status = "missing_painting"
            status_reason = "confirmed base row and static row exist but local painting is absent"
        else:
            status = "fully_prepared"
            status_reason = ("single confirmed JP base row, Dynamic row and Static fallback painting are present"
                             if static_fallback else
                             "single confirmed JP base row, static row and local painting are present")
        records.append({
            "shipId": ship_id, "dockSkinId": str(dock_row.get("skinId")),
            "dockTemplateId": str(metadata.get(ship_id, {}).get("templateId", dock_row.get("skinId"))),
            "jpBaseSkinId": base_id, "jpBaseMetadata": base, "jpBaseMatchCount": len(matches),
            "dockSkinMatchesBase": bool(base_id and str(dock_row.get("skinId")) == base_id),
            "staticCatalogRegistered": bool(static_row), "localPaintingPath": str(image_path.relative_to(ROOT)).replace("\\", "/") if image_path else None,
            "localPaintingAvailable": local_painting, "jpPaintingManifestAvailable": bool(painting and painting.casefold() in manifest),
            "jpPaintingHttpChecked": http_result["checked"], "jpPaintingHttpAvailable": http_result["available"],
            "jpPaintingHttpStatus": http_result.get("status"), "jpPaintingSourceAvailable": bool(http_result["available"]),
            "jpPaintingSourceUrl": f"https://azlassets.nagami.moe/JP/painting/{painting}.png" if painting else None,
            "dynamicModelAvailable": dynamic, "category": category, "categoryEvidence": category_reason,
            "staticFallbackAvailable": static_fallback,
            "status": status, "statusReason": status_reason,
        })
    statuses = Counter(row["status"] for row in records)
    categories = Counter(row["category"] for row in records)
    for name in ("ordinary", "META", "PR/DR", "collaboration", "special", "unknown"):
        categories.setdefault(name, 0)
    category_groups = {name: [row for row in records if row["category"] == name]
                       for name in categories}
    report = {"schemaVersion": 2, "audit": "ALR-076 JP default skin coverage",
              "inputs": {"jpLua": str(lua_path.relative_to(ROOT)).replace("\\", "/"), "staticCatalog": str(static_path.relative_to(ROOT)).replace("\\", "/"), "dockCatalog": str(dock_path.relative_to(ROOT)).replace("\\", "/"), "dockCatalogFull": str(full_path.relative_to(ROOT)).replace("\\", "/"), "dockMetadata": str(metadata_path.relative_to(ROOT)).replace("\\", "/"), "spineCatalog": str(spine_path.relative_to(ROOT)).replace("\\", "/"), "paintingManifest": str(painting_manifest_path.relative_to(ROOT)).replace("\\", "/")},
              "counts": {"checkedGroups": len(records), "statuses": dict(statuses), "categories": dict(categories)},
              "categories": category_groups,
              "groups": records}
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "assets/alr076-default-skin-audit.json")
    args = parser.parse_args()
    report = audit(output_path=args.output)
    print(json.dumps(report["counts"], ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
