"""Read-only ALR-085 audit of JP Dynamic and DualForm catalog coverage."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
DEFAULT_OUTPUT = ASSETS / "alr085-dynamic-dualform-audit.json"
STATIC_FALLBACK_IDS = {"101170", "201210", "301050", "301160", "312010", "317020", "401230"}


def _field(block: str, name: str):
    match = re.search(
        r"^\s*" + re.escape(name) + r"\s*=\s*(?:\"((?:\\.|[^\"])*)\"|(-?\d+))\s*,?\s*$",
        block,
        re.M,
    )
    if not match:
        return None
    return match.group(1).replace('\\"', '"') if match.group(1) is not None else int(match.group(2))


def _next_value(block: str, name: str):
    match = re.search(r"^\s*" + re.escape(name) + r"\s*=\s*(\d+)", block, re.M)
    return match.group(1) if match else None


def _table_section(source: str, marker: str) -> str:
    start = source.find(marker)
    if start < 0:
        return ""
    opening = source.find("{", start)
    if opening < 0:
        return ""
    depth = 0
    quoted = False
    escaped = False
    for index in range(opening, len(source)):
        char = source[index]
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
            continue
        if char == '"':
            quoted = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return source[opening:index + 1]
    return ""


def _change_skin(block: str) -> dict:
    start = block.find("change_skin")
    if start < 0:
        return {}
    section = _table_section(block[start:], "change_skin")
    result = {}
    for name in ("group", "next", "state", "index"):
        value = _next_value(section, name)
        if value is not None:
            result[name] = value
    action = re.search(r'^\s*action\s*=\s*"([^"]*)"', section, re.M)
    if action:
        result["action"] = action.group(1)
    return result


def parse_jp_rows(path: Path) -> dict[tuple[str, str], dict]:
    source = path.read_text(encoding="utf-8")
    rows = {}
    for match in re.finditer(
        r"_G\.pg\.base\.ship_skin_template\[(\d+)\]\s*=\s*\{(.*?)(?=\n\})",
        source,
        re.S,
    ):
        block = match.group(2)
        ship_id = _field(block, "ship_group")
        if ship_id is None:
            continue
        skin_id = match.group(1)
        rows[(str(ship_id), skin_id)] = {
            "skinId": skin_id,
            "shipId": str(ship_id),
            "groupIndex": _field(block, "group_index"),
            "name": _field(block, "name"),
            "painting": _field(block, "painting"),
            "prefab": _field(block, "prefab"),
            "skinType": _field(block, "skin_type"),
            "voiceActor": _field(block, "voice_actor"),
            "l2dDynamic": bool(re.search(r"^\s*l2d_animations\s*=\s*\{", block, re.M)),
            "spineUseLive2d": _field(block, "spine_use_live2d"),
            "changeSkin": _change_skin(block),
        }
    return rows


def _index(rows: list[dict], ship_key: str = "shipId", skin_key: str = "skinId"):
    indexed = defaultdict(list)
    for row in rows:
        if isinstance(row, dict) and row.get(ship_key) is not None and row.get(skin_key) is not None:
            indexed[(str(row[ship_key]), str(row[skin_key]))].append(row)
    return indexed


def _read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _cubism_package(folder: str | None, assets_root: Path = ASSETS, root: Path = ROOT) -> dict:
    if not folder:
        return {"folder": None, "directory": False, "model3": False, "referencedFiles": 0,
                "missingFiles": [], "complete": False}
    directory = assets_root / folder
    model_path = directory / f"{folder}.model3.json"
    result = {"folder": folder, "directory": directory.is_dir(), "model3": model_path.is_file(),
              "referencedFiles": 0, "missingFiles": [], "complete": False}
    if not model_path.is_file():
        return result
    try:
        model = _read_json(model_path)
        refs = model.get("FileReferences", {})
        references = []
        for key in ("Moc", "Physics"):
            if refs.get(key):
                references.append(refs[key])
        references.extend(refs.get("Textures", []))
        for motions in refs.get("Motions", {}).values():
            for motion in motions:
                if motion.get("File"):
                    references.append(motion["File"])
        result["referencedFiles"] = len(references)
        result["missingFiles"] = [str((directory / name).relative_to(root)).replace("\\", "/")
                                   for name in references if not (directory / name).is_file()]
        result["complete"] = result["directory"] and not result["missingFiles"]
    except (OSError, UnicodeError, json.JSONDecodeError, TypeError):
        result["missingFiles"] = [str(model_path.relative_to(root)).replace("\\", "/")]
    return result


def _spine_package(model: dict, assets_root: Path = ASSETS, root: Path = ROOT) -> dict:
    folder = model.get("folder")
    directory = assets_root / folder if folder else None
    missing = []
    layers = model.get("layers", []) if isinstance(model.get("layers"), list) else []
    for layer in layers:
        for name in (layer.get("skeleton"), layer.get("atlas")):
            if name and directory and not (directory / name).is_file():
                missing.append(str((directory / name).relative_to(root)).replace("\\", "/"))
    return {"folder": folder, "directory": bool(directory and directory.is_dir()),
            "layers": len(layers), "missingFiles": missing,
            "complete": bool(directory and directory.is_dir() and layers and not missing)}


def _static_info(row: dict | None, root: Path = ROOT) -> dict:
    if not row:
        return {"mapped": False, "kind": None, "imageAvailable": False, "imageFile": False,
                "voiceCount": 0, "voiceFiles": 0}
    image_path = root / row.get("imagePath", "") if row.get("imagePath") else None
    voices = row.get("voices", []) if isinstance(row.get("voices"), list) else []
    voice_files = sum(bool(v.get("audioPath") and (root / v["audioPath"]).is_file())
                      for v in voices if isinstance(v, dict))
    return {"mapped": True, "kind": row.get("kind"),
            "imageAvailable": row.get("imageAvailable") is True,
            "imageFile": bool(image_path and image_path.is_file()),
            "voiceCount": len(voices), "voiceFiles": voice_files,
            "painting": row.get("painting"), "imagePath": row.get("imagePath"),
            "staticFallback": row.get("staticFallback") is True}


def _viewer_mode(key: tuple[str, str], cubism: bool, spine: bool, static: dict) -> tuple[str, bool]:
    _, skin_id = key
    if spine:
        return "spine", True
    if cubism and (skin_id in STATIC_FALLBACK_IDS or skin_id == "9600032") and static.get("mapped"):
        return "dual", True
    if cubism:
        return "live2d", False
    if static.get("mapped"):
        return "static", False
    return "unavailable", False


def _dualform_pairs(jp_rows: dict, cubism_keys: set, spine_keys: set) -> list[dict]:
    pairs = []
    seen = set()
    for key, row in jp_rows.items():
        next_id = row.get("changeSkin", {}).get("next")
        if not next_id:
            continue
        other_key = (key[0], str(next_id))
        other = jp_rows.get(other_key)
        if not other or other.get("changeSkin", {}).get("next") != key[1] or key in seen:
            continue
        if not ((key in cubism_keys and other_key in spine_keys) or
                (key in spine_keys and other_key in cubism_keys)):
            continue
        seen.update((key, other_key))
        voice_actors_present = row.get("voiceActor") is not None and other.get("voiceActor") is not None
        evidence = {
            "sameShipGroup": key[0] == other_key[0],
            "voiceActorEvidencePresent": voice_actors_present,
            "sameVoiceActor": voice_actors_present and row.get("voiceActor") == other.get("voiceActor"),
            "sameName": row.get("name") == other.get("name"),
            "reciprocalChangeSkinNext": True,
            "sameChangeSkinGroup": row.get("changeSkin", {}).get("group") == other.get("changeSkin", {}).get("group") == key[0],
            "sameChangeSkinAction": row.get("changeSkin", {}).get("action") == other.get("changeSkin", {}).get("action"),
            "changeSkinActionEvidencePresent": bool(row.get("changeSkin", {}).get("action")) and bool(other.get("changeSkin", {}).get("action")),
        }
        confirmed = (evidence["sameShipGroup"] and evidence["sameVoiceActor"] and
                     evidence["reciprocalChangeSkinNext"] and evidence["sameChangeSkinGroup"] and
                     evidence["sameChangeSkinAction"] and evidence["changeSkinActionEvidencePresent"])
        golden = set((key[1], other_key[1])) == {"9600032", "9600033"}
        pairs.append({"shipId": key[0], "skinIds": [key[1], other_key[1]],
                      "cubismSkinId": key[1] if key in cubism_keys else other_key[1],
                      "spineSkinId": other_key[1] if key in cubism_keys else key[1],
                      "evidence": evidence, "identityConfirmed": confirmed,
                      "goldenHindReference": golden,
                      "status": "reference_handled" if golden and confirmed else
                                ("dualform_split" if confirmed else "unconfirmed")})
    return pairs


def _fingerprint(path: Path, root: Path) -> dict:
    data = path.read_bytes()
    return {"path": str(path.relative_to(root)).replace("\\", "/"),
            "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def _viewer_logic_evidence(path: Path) -> dict:
    source = path.read_text(encoding="utf-8")
    required = {
        "fallbackAllowList": all(value in source for value in STATIC_FALLBACK_IDS),
        "dualModeBranch": "live && staticFallback ? 'dual'" in source,
        "dualSelectionBranch": "skin.mode === 'dual' && skin.folder" in source,
        "toggleBranch": "isStaticFallback" in source and "Static / Dynamic" in source,
    }
    return {"sourceSha256": hashlib.sha256(source.encode("utf-8")).hexdigest(), **required,
            "allRequiredPatternsPresent": all(required.values()),
            "classification": "source_mirror_inferred_until_runtime_case"}


def audit(output_path: Path = DEFAULT_OUTPUT, *, assets_root: Path = ASSETS,
          root: Path = ROOT, viewer_path: Path | None = None,
          full_path: Path | None = None, dock_path: Path | None = None,
          static_path: Path | None = None, spine_path: Path | None = None,
          jp_path: Path | None = None) -> dict:
    full_path = full_path or assets_root / "dock-catalog-full.json"
    dock_path = dock_path or assets_root / "dock-catalog.json"
    static_path = static_path or assets_root / "static-skin-catalog.json"
    spine_path = spine_path or assets_root / "spine-catalog.json"
    jp_path = jp_path or assets_root / "alr076-current-jp-ship-skin-template.lua"
    viewer_path = viewer_path or root / "js/viewer-runtime.js"
    viewer_logic = _viewer_logic_evidence(viewer_path)
    full = _read_json(full_path)
    dock = _read_json(dock_path)
    static_catalog = _read_json(static_path)
    spine_catalog = _read_json(spine_path)
    jp_rows = parse_jp_rows(jp_path)
    static_rows = _index([skin | {"shipId": ship.get("shipId")} for ship in static_catalog.get("ships", [])
                          for skin in ship.get("skins", [])])
    dock_rows = _index(dock)
    spine_models = {str(model.get("prefab")): model for model in spine_catalog.get("models", [])}
    spine_rows = _index([skin | {"prefab": model.get("prefab")} for model in spine_catalog.get("models", [])
                         for skin in model.get("jpSkins", [])])
    all_keys = set(jp_rows) | set(static_rows) | set(dock_rows) | set(spine_rows)
    cubism_keys = {key for key, rows in dock_rows.items() if any(row.get("mode") != "spine" for row in rows)}
    spine_keys = {key for key in set(dock_rows) | set(spine_rows)
                  if any(row.get("mode") == "spine" for row in dock_rows.get(key, [])) or key in spine_rows}
    duplicate_sources = {
        "static": {key: len(rows) for key, rows in static_rows.items() if len(rows) > 1},
        "dock": {key: len(rows) for key, rows in dock_rows.items() if len(rows) > 1},
        "spine": {key: len(rows) for key, rows in spine_rows.items() if len(rows) > 1},
        "jp": {},
    }
    records = []
    issues = []
    category_counts = Counter()
    detail_counts = Counter()
    for key in sorted(all_keys):
        ship_id, skin_id = key
        static = _static_info(static_rows[key][0] if static_rows.get(key) else None, root)
        static["staticFallback"] = static["mapped"] and (static["staticFallback"] or skin_id in STATIC_FALLBACK_IDS)
        cubism_row = next((row for row in dock_rows.get(key, []) if row.get("mode") != "spine"), None)
        spine_row = next((row for row in dock_rows.get(key, []) if row.get("mode") == "spine"), None)
        spine_model = spine_models.get(str(spine_row.get("prefab"))) if spine_row and spine_row.get("prefab") else None
        if not spine_model and spine_rows.get(key):
            spine_model = spine_models.get(str(spine_rows[key][0].get("prefab")))
        cubism = _cubism_package(cubism_row.get("folder") if cubism_row else None, assets_root, root)
        spine = _spine_package(spine_model, assets_root, root) if spine_model else {"folder": None, "directory": False, "layers": 0, "missingFiles": [], "complete": False}
        dynamic_intent = bool(cubism_row or spine_row or static.get("kind") == "live2d" or jp_rows.get(key, {}).get("l2dDynamic"))
        mode, toggle = _viewer_mode(key, bool(cubism_row), bool(spine_row), static)
        row_issues = []
        if dynamic_intent and not static["mapped"]:
            row_issues.append("missing_mapping")
        if dynamic_intent and static["mapped"] and not static["imageFile"]:
            row_issues.append("missing_resources")
        if cubism_row and not cubism["complete"]:
            row_issues.append("missing_resources")
        if spine_row and not spine["complete"]:
            row_issues.append("missing_resources")
        if dynamic_intent and not cubism_row and not spine_row:
            row_issues.append("missing_mapping")
            prefab = jp_rows.get(key, {}).get("prefab") or static.get("painting")
            if prefab and not (ASSETS / prefab).is_dir():
                row_issues.append("missing_resources")
        if cubism_row and static["mapped"] and not toggle:
            row_issues.append("toggle_inferred_missing")
        for source, duplicates in duplicate_sources.items():
            if key in duplicates:
                row_issues.append("duplicate")
        row_issues = sorted(set(row_issues))
        for category in row_issues:
            category_counts[category] += 1
            if category == "missing_mapping":
                detail = "dynamic_catalog_missing" if not cubism_row and not spine_row else "static_catalog_missing"
            elif category == "missing_resources":
                detail = "dynamic_package_missing" if not cubism_row and not spine_row else \
                    ("cubism_package_incomplete" if cubism_row else "spine_package_incomplete")
            elif category == "toggle_inferred_missing":
                detail = "cubism_static_dynamic_toggle_missing"
            elif category == "duplicate":
                detail = "source_catalog_duplicate"
            else:
                detail = category
            detail_counts[detail] += 1
            issues.append({"category": category, "shipId": ship_id, "skinId": skin_id,
                           "priority": "P1" if category == "dualform_split" else "P2",
                           "detail": detail,
                           "reason": "Dynamic record has no verified static mapping" if category == "missing_mapping" else
                                     "Dynamic package resource is missing or incomplete" if category == "missing_resources" else
                                     "Viewer mode logic infers no Static / Dynamic toggle for this Cubism row" if category == "toggle_inferred_missing" else
                                     "Catalog source contains duplicate identity key"})
        records.append({"shipId": ship_id, "skinId": skin_id,
                        "jpMetadata": jp_rows.get(key), "static": static,
                        "dynamic": {"cubismMapped": bool(cubism_row), "cubismFolder": cubism_row.get("folder") if cubism_row else None,
                                     "cubismPackage": cubism, "spineMapped": bool(spine_row),
                                     "spinePrefab": spine_row.get("prefab") if spine_row else None,
                                     "spinePackage": spine},
                        "viewer": {"mode": mode, "modeConfidence": "source_mirror_inferred",
                                   "toggleAvailableInferred": toggle,
                                   "duplicateKey": bool(row_issues and "duplicate" in row_issues)},
                        "issues": row_issues})
    pairs = _dualform_pairs(jp_rows, cubism_keys, spine_keys)
    for pair in pairs:
        if pair["status"] == "dualform_split":
            category_counts["dualform_split"] += 1
            detail_counts["confirmed_dualform_split"] += 1
            issues.append({"category": "dualform_split", "shipId": pair["shipId"],
                           "skinIds": pair["skinIds"], "priority": "P1",
                           "detail": "confirmed_dualform_split",
                           "reason": "Explicit reciprocal change_skin links a verified Cubism and Spine form, while Viewer exposes separate skin IDs"})
    counts = {
        "dockGroups": len(full), "jpMetadataRows": len(jp_rows), "skinIdsAudited": len(records),
        "staticRows": len(static_rows), "cubismDockRows": len(cubism_keys),
        "cubismDockMappings": sum(len(rows) for key, rows in dock_rows.items() if key in cubism_keys),
        "spineDockRows": sum(len(rows) for key, rows in dock_rows.items() if key in spine_keys),
        "spineCatalogRows": sum(len(model.get("jpSkins", [])) for model in spine_catalog.get("models", [])),
        "spineModels": len(spine_catalog.get("models", [])),
        "cubismPackagesComplete": sum(r["dynamic"]["cubismPackage"]["complete"] for r in records if r["dynamic"]["cubismMapped"]),
        "spinePackagesComplete": sum(r["dynamic"]["spinePackage"]["complete"] for r in records if r["dynamic"]["spineMapped"]),
        "toggleAvailableInferred": sum(r["viewer"]["toggleAvailableInferred"] for r in records if r["dynamic"]["cubismMapped"] or r["dynamic"]["spineMapped"]),
        "toggleMissingInferred": category_counts["toggle_inferred_missing"],
        "dualformPairs": len(pairs), "dualformSplits": category_counts["dualform_split"],
        "issuesByCategory": dict(category_counts), "issuesByDetail": dict(detail_counts),
    }
    priority = Counter(item["priority"] for item in issues)
    report = {"schemaVersion": 1, "audit": "ALR-085 Dynamic / DualForm JP Dock audit",
              "readOnly": True,
              "generatedAt": datetime.now(timezone.utc).isoformat(),
              "viewerModeEvidence": viewer_logic,
              "inputs": {"jpLua": _fingerprint(jp_path, root),
                          "staticCatalog": _fingerprint(static_path, root),
                          "dockCatalog": _fingerprint(dock_path, root),
                          "dockCatalogFull": _fingerprint(full_path, root),
                          "spineCatalog": _fingerprint(spine_path, root),
                          "viewerSource": _fingerprint(viewer_path, root)},
              "counts": counts, "priorityCounts": dict(priority),
              "reference": {"shipId": "960003", "skinIds": ["9600032", "9600033"],
                            "rule": "explicit reciprocal change_skin, same ship group and voice actor are required for identity confirmation"},
              "dualformPairs": pairs, "issues": issues, "records": records}
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    report = audit(args.output)
    print(json.dumps({"counts": report["counts"], "priorityCounts": report["priorityCounts"]}, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
