"""Prepare JP SpinePainting packages from the owner's local MuMu bundles."""
from __future__ import annotations

import argparse
import gc
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
INVENTORY = ASSETS / "spine-inventory.json"
PACKAGE_ROOT = ASSETS / "spine-painting"
REPORT_PATH = ASSETS / "spine-bulk-report.json"
DOCK_PATH = ASSETS / "dock-catalog.json"
SPINE_CATALOG_PATH = ASSETS / "spine-catalog.json"
DEVICE_ROOT = "/sdcard/Android/data/com.YoStarJP.AzurLane/files/AssetBundles/spinepainting"
RUNTIME_PATH = ASSETS / "spine-probe" / "runtime" / "spine-webgl-3.8.js"

NODE_PARSE = r"""
const fs = require('fs');
const vm = require('vm');
const source = fs.readFileSync(process.argv[1], 'utf8');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const context = { console };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(source, context);
const spine = context.spine;
const region = {
  u: 0, v: 0, u2: 1, v2: 1, width: 4096, height: 4096,
  originalWidth: 4096, originalHeight: 4096,
  offsetX: 0, offsetY: 0, rotate: false, degrees: 0, renderObject: null
};
const loader = new spine.AtlasAttachmentLoader({ findRegion: () => region });
const results = [];
for (const layer of input) {
  const bytes = fs.readFileSync(layer.path);
  const data = new spine.SkeletonBinary(loader).readSkeletonData(bytes);
  const names = data.animations.map(animation => animation.name);
  results.push({ name: layer.name, version: data.version, bones: data.bones.length,
    slots: data.slots.length, animation: layer.animation, animations: names,
    animationDetails: data.animations.map(animation => ({ name: animation.name, duration: animation.duration })) });
}
process.stdout.write(JSON.stringify(results));
"""


def digest(path: Path, algorithm: str = "md5") -> str:
    result = hashlib.new(algorithm)
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def load_unitypy(research_root: Path):
    try:
        import UnityPy  # type: ignore[import-not-found]
    except ImportError:
        paths = [research_root / ".venv" / "Lib" / "site-packages", research_root]
        for path in paths:
            if path.is_dir() and str(path) not in sys.path:
                sys.path.insert(0, str(path))
        import UnityPy  # type: ignore[import-not-found,no-redef]
    UnityPy.config.FALLBACK_UNITY_VERSION = "2022.3.62f3"
    return UnityPy


def find_adb(explicit: str | None) -> str:
    if explicit:
        return explicit
    from shutil import which

    found = which("adb.exe") or which("adb")
    if found:
        return found
    default = Path(r"C:\Program Files\Netease\MuMuPlayer\nx_main\adb.exe")
    if default.is_file():
        return str(default)
    raise FileNotFoundError("adb was not found. Use --adb-path to select MuMu's adb.exe.")


def pull_verified_bundle(adb: str, serial: str, prefab: str, suffix: str,
                         details: dict[str, Any], cache: Path) -> Path:
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / f"{prefab}{suffix}"
    expected = details["md5"]
    if path.is_file() and path.stat().st_size == details["bytes"] and digest(path) == expected:
        return path
    path.unlink(missing_ok=True)
    remote = f"{DEVICE_ROOT}/{prefab}{suffix}"
    result = subprocess.run([adb, "-s", serial, "pull", remote, str(path)],
                            capture_output=True, text=True, timeout=180)
    if result.returncode != 0 or not path.is_file():
        path.unlink(missing_ok=True)
        raise RuntimeError(f"MuMu pull failed for {prefab}{suffix}: {result.stderr.strip()}")
    if path.stat().st_size != details["bytes"] or digest(path) != expected:
        actual = digest(path) if path.is_file() else "missing"
        path.unlink(missing_ok=True)
        raise RuntimeError(f"MuMu hash mismatch for {prefab}{suffix}: {actual} != {expected}")
    return path


def script_class(component: Any) -> str:
    try:
        return str(component.read().m_Script.read().m_ClassName)
    except (AttributeError, FileNotFoundError, KeyError):
        tree = component.read_typetree()
        pointer = tree.get("m_Script", {})
        try:
            return str(component.assets_file.objects[pointer["m_PathID"]].read().m_ClassName)
        except (AttributeError, KeyError):
            return ""


def canvas_for(game_object_id: int, transform_data: dict[int, dict[str, Any]],
               canvas_orders: dict[int, int], game_by_transform: dict[int, int]) -> tuple[int, int]:
    current = game_object_id
    visited: set[int] = set()
    while current not in visited:
        visited.add(current)
        if current in canvas_orders:
            transform = next((item for item, data in transform_data.items()
                              if data.get("m_GameObject", {}).get("m_PathID") == current), None)
            root_order = transform_data.get(transform, {}).get("m_RootOrder", 0) if transform else 0
            return canvas_orders[current], int(root_order or 0)
        transform_id = next((item for item, data in transform_data.items()
                             if data.get("m_GameObject", {}).get("m_PathID") == current), None)
        if transform_id is None:
            break
        parent = transform_data[transform_id].get("m_Father", {}).get("m_PathID", 0)
        if not parent:
            break
        current = game_by_transform.get(parent, 0)
    return 0, 0


def text_asset_bytes(value: Any, name: str) -> bytes:
    data = value.m_Script
    if isinstance(data, bytes):
        result = data
    elif isinstance(data, str):
        result = data.encode("utf-8", "surrogateescape")
    else:
        raise TypeError(f"Unsupported TextAsset payload type for {name}: {type(data).__name__}")
    if not result:
        raise ValueError(f"TextAsset is empty: {name}")
    return result


def atlas_page_names(text: str) -> list[str]:
    lines = text.splitlines()
    pages = []
    for index, line in enumerate(lines):
        if line and not line[0].isspace() and index + 1 < len(lines) and lines[index + 1].lstrip().startswith("size:"):
            pages.append(line.strip())
    return pages


def extract_package(UnityPy: Any, prefab_path: Path, resource_path: Path,
                    target: Path, prefab: str, skin_matches: list[dict[str, Any]],
                    source_hashes: dict[str, str]) -> dict[str, Any]:
    env = UnityPy.load(str(prefab_path))
    env.load_file(str(resource_path), is_dependency=True)
    objects = [obj for serialized in env.cabs.values() if hasattr(serialized, "objects")
               for obj in serialized.objects.values()]
    scripts = {obj.path_id: obj.read() for obj in objects if obj.type.name == "MonoScript"}
    game_objects = {obj.path_id: obj.read() for obj in objects if obj.type.name == "GameObject"}
    transforms = {obj.path_id: obj.read_typetree() for obj in objects
                  if obj.type.name in ("RectTransform", "Transform")}
    game_by_transform = {
        transform_id: int(data.get("m_GameObject", {}).get("m_PathID", 0))
        for transform_id, data in transforms.items()
    }
    canvas_orders: dict[int, int] = {}
    for obj in objects:
        if obj.type.name == "Canvas":
            tree = obj.read_typetree()
            game_id = int(tree.get("m_GameObject", {}).get("m_PathID", 0))
            canvas_orders[game_id] = int(tree.get("m_SortingOrder", 0))

    graphics = []
    for obj in objects:
        if obj.type.name != "MonoBehaviour" or script_class(obj) != "SkeletonGraphic":
            continue
        tree = obj.read_typetree()
        graphic = obj.read()
        game_id = int(tree.get("m_GameObject", {}).get("m_PathID", 0))
        game_object = game_objects.get(game_id)
        game_name = str(getattr(game_object, "m_Name", ""))
        skeleton_asset = graphic.skeletonDataAsset.read()
        skeleton_tree = graphic.skeletonDataAsset.read_typetree()
        skeleton_json = graphic.skeletonDataAsset.read().skeletonJSON.read()
        atlas_files = []
        pages = []
        for atlas_pointer in skeleton_asset.atlasAssets:
            atlas_asset = atlas_pointer.read()
            atlas_text_asset = atlas_asset.atlasFile.read()
            atlas_text = str(atlas_text_asset.m_Script)
            atlas_name = str(atlas_text_asset.m_Name)
            atlas_files.append((atlas_name, atlas_text))
            pages.extend(atlas_page_names(atlas_text))
        sorting_order, root_order = canvas_for(game_id, transforms, canvas_orders, game_by_transform)
        animation = str(getattr(graphic, "startingAnimation", "normal") or "normal")
        graphics.append({
            "gameObject": game_name,
            "skeletonName": str(getattr(skeleton_json, "m_Name", "")),
            "skeletonBytes": text_asset_bytes(skeleton_json, str(getattr(skeleton_json, "m_Name", ""))),
            "atlasFiles": atlas_files,
            "pageNames": list(dict.fromkeys(pages)),
            "sortOrder": sorting_order,
            "rootOrder": root_order,
            "animation": animation,
            "loop": bool(getattr(graphic, "startingLoop", 1)),
            "timeScale": float(getattr(graphic, "timeScale", 1.0)),
            "scale": float(skeleton_tree.get("scale", 1.0)),
        })
    if not graphics:
        raise ValueError("Prefab contains no Spine.Unity.SkeletonGraphic component")
    graphics.sort(key=lambda item: (item["sortOrder"], item["rootOrder"]))

    textures: dict[str, Any] = {}
    for obj in objects:
        if obj.type.name == "Texture2D":
            texture = obj.read()
            textures[str(texture.m_Name)] = texture
    target.mkdir(parents=True, exist_ok=True)
    layers = []
    for index, graphic in enumerate(graphics):
        skeleton_name = Path(graphic["skeletonName"]).stem
        if not skeleton_name:
            skeleton_name = Path(graphic["atlasFiles"][0][0]).stem
        skeleton_file = f"{skeleton_name}.skel.bytes"
        (target / skeleton_file).write_bytes(graphic["skeletonBytes"])
        atlas_paths = []
        for atlas_name, atlas_text in graphic["atlasFiles"]:
            atlas_path = target / Path(atlas_name).name
            atlas_path.write_text(atlas_text, encoding="utf-8")
            atlas_paths.append(atlas_path.name)
        for page in graphic["pageNames"]:
            page_path = Path(page)
            texture_name = page_path.stem
            texture = textures.get(texture_name)
            if texture is None:
                raise FileNotFoundError(f"Atlas page {page} has no matching Texture2D {texture_name}")
            texture_path = target / page_path.name
            if not texture_path.exists():
                image = texture.image
                if image is None:
                    raise ValueError(f"Texture2D has no decoded image: {texture_name}")
                image.save(texture_path, format="PNG")
            if not texture_path.is_file() or texture_path.stat().st_size == 0:
                raise ValueError(f"Extracted atlas page is empty: {page}")
        layers.append({
            "name": graphic["gameObject"] or skeleton_name,
            "skeleton": skeleton_file,
            "atlas": atlas_paths[0] if len(atlas_paths) == 1 else None,
            "atlases": atlas_paths,
            "sortOrder": graphic["sortOrder"],
            "rootOrder": graphic["rootOrder"],
            "animation": graphic["animation"],
            "loop": graphic["loop"],
            "timeScale": graphic["timeScale"],
            "scale": graphic["scale"],
        })
    if len({layer["skeleton"] for layer in layers}) != len(layers):
        raise ValueError("Prefab references duplicate skeleton TextAssets")
    for page in {page for layer in graphics for page in layer["pageNames"]}:
        if not (target / Path(page).name).is_file():
            raise FileNotFoundError(f"Atlas page was not extracted: {page}")

    package = {
        "schemaVersion": 1,
        "region": "JP",
        "prefab": prefab,
        "shipSkinMappings": skin_matches,
        "sourceHashes": source_hashes,
        "layers": layers,
    }
    (target / "spine-package.json").write_text(
        json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return package


def validate_with_runtime(package_dir: Path, package: dict[str, Any], runtime_path: Path) -> list[dict[str, Any]]:
    inputs = [{"name": layer["name"], "path": str(package_dir / layer["skeleton"]),
               "animation": layer["animation"]} for layer in package["layers"]]
    result = subprocess.run(["node", "-e", NODE_PARSE, str(runtime_path)],
                            input=json.dumps(inputs), capture_output=True, text=True, timeout=180)
    if result.returncode != 0:
        raise RuntimeError(f"Spine 3.8.99 parser rejected package: {result.stderr.strip()[:800]}")
    parsed = json.loads(result.stdout)
    if len(parsed) != len(package["layers"]):
        raise ValueError("Spine runtime parse count does not match SkeletonGraphic layer count")
    if any(item.get("version") != "3.8.99" for item in parsed):
        raise ValueError("Spine skeleton version is incompatible with local runtime 3.8.99")
    for layer, runtime_layer in zip(package["layers"], parsed):
        names = runtime_layer.get("animations", [])
        if not names:
            raise ValueError(f"{layer['name']} has no playable Spine animations")
        if layer.get("animation") not in names:
            preferred = next((name for name in ("normal", "idle", "stand", "touch") if name in names), names[0])
            layer["requestedAnimation"] = layer.get("animation")
            layer["animation"] = preferred
            runtime_layer["animation"] = preferred
        runtime_layer["duration"] = next(item["duration"] for item in runtime_layer["animationDetails"]
                                         if item["name"] == runtime_layer["animation"])
    return parsed


def package_is_ready(path: Path, source_hashes: dict[str, str]) -> tuple[bool, dict[str, Any] | None]:
    manifest = path / "spine-package.json"
    if not manifest.is_file():
        return False, None
    try:
        package = json.loads(manifest.read_text(encoding="utf-8"))
        if package.get("sourceHashes") != source_hashes:
            return False, package
        for layer in package.get("layers", []):
            if not (path / layer["skeleton"]).is_file() or not (path / layer["skeleton"]).stat().st_size:
                return False, package
            if not layer.get("atlases"):
                return False, package
            if any(not (path / atlas).is_file() or not (path / atlas).stat().st_size
                   for atlas in layer["atlases"]):
                return False, package
            for atlas in layer["atlases"]:
                pages = atlas_page_names((path / atlas).read_text(encoding="utf-8"))
                if any(not (path / Path(page).name).is_file() or not (path / Path(page).name).stat().st_size
                       for page in pages):
                    return False, package
        return bool(package.get("layers")), package
    except (OSError, ValueError, KeyError, TypeError):
        return False, None


def read_report(path: Path) -> dict[str, Any]:
    if path.is_file():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    return {"schemaVersion": 1, "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "prefabsProcessed": 0, "modelsImported": 0, "skinIdsRegistered": 0,
            "newResourceBytes": 0, "items": [], "orphanResources": []}


def rebuild_catalogs(items: list[dict[str, Any]]) -> tuple[int, int]:
    from tools.spine_identities import normalize_models, normalize_dock
    confirmed = normalize_models([item for item in items if item.get("status") == "ready"])
    existing = json.loads(DOCK_PATH.read_text(encoding="utf-8")) if DOCK_PATH.is_file() else []
    by_key = {(str(item.get("shipId")), str(item.get("skinId"))): item for item in existing}
    packages = []
    for item in items:
        if item.get("status") != "ready":
            continue
        package = item.get("package") or {}
        prefab = item["prefab"]
        folder = f"spine-painting/{prefab}"
        for skin in item.get("jpSkins", []):
            ship_id, skin_id = str(skin["shipId"]), str(skin["skinId"])
            key = ship_id, skin_id
            prior = by_key.get(key)
            if prior and prior.get("mode") != "spine":
                item.setdefault("registrationWarnings", []).append(
                    f"Dock key already belongs to {prior.get('folder')}, preserved existing entry"
                )
                continue
            entry = {"shipId": ship_id, "skinId": skin_id,
                     "displayName": skin.get("nameJP") or f"{prefab} · {skin_id}",
                     "folder": folder, "mode": "spine", "prefab": prefab}
            by_key[key] = entry
        if package:
            packages.append({"prefab": prefab, "folder": folder, "layers": package["layers"],
                             "sourceHashes": package["sourceHashes"], "jpSkins": item.get("jpSkins", [])})
    dock = sorted(by_key.values(), key=lambda item: (str(item.get("displayName", "")).casefold(),
                                                      str(item.get("skinId", ""))))
    normalize_dock(dock, confirmed)
    temporary = DOCK_PATH.with_suffix(".json.part")
    temporary.write_text(json.dumps(dock, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, DOCK_PATH)
    catalog = {"schemaVersion": 1, "models": packages}
    temporary = SPINE_CATALOG_PATH.with_suffix(".json.part")
    temporary.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, SPINE_CATALOG_PATH)
    expected = {(str(skin["shipId"]), str(skin["skinId"]))
                for item in items if item.get("status") == "ready"
                for skin in item.get("jpSkins", [])}
    actual = {(str(row.get("shipId")), str(row.get("skinId")))
              for row in dock if row.get("mode") == "spine"}
    registered = len(expected & actual)
    return len(dock), registered


def save_report(path: Path, report: dict[str, Any]) -> None:
    report["prefabsProcessed"] = len(report.get("items", []))
    report["modelsImported"] = sum(item.get("status") == "ready" for item in report.get("items", []))
    report["extractedSkinIds"] = len({str(skin["skinId"]) for item in report.get("items", [])
                                      if item.get("status") == "ready" for skin in item.get("jpSkins", [])})
    try:
        dock = json.loads(DOCK_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        dock = []
    expected = {(str(item["prefab"]), str(skin["shipId"]), str(skin["skinId"]))
                for item in report.get("items", []) if item.get("status") == "ready"
                for skin in item.get("jpSkins", [])}
    actual = {(str(row.get("prefab")), str(row.get("shipId")), str(row.get("skinId")))
              for row in dock if row.get("mode") == "spine"}
    expected_ids = {(ship_id, skin_id) for _, ship_id, skin_id in expected}
    actual_ids = {(ship_id, skin_id) for _, ship_id, skin_id in actual}
    registered = expected_ids & actual_ids
    report["extractedSkinIds"] = len({skin_id for _, _, skin_id in expected})
    report["registeredSkinIds"] = len({skin_id for _, skin_id in registered})
    report["skinIdsRegistered"] = report["registeredSkinIds"]
    report["registeredPackageMappings"] = len(expected & actual)
    report["skippedRegistrationCollisions"] = [
        {"prefab": prefab, "shipId": ship_id, "skinId": skin_id}
        for prefab, ship_id, skin_id in sorted(expected - actual)
        if (ship_id, skin_id) not in actual_ids and any(
            row.get("shipId") == ship_id and row.get("skinId") == skin_id for row in dock
        )
    ]
    report["prefabAssociationWarnings"] = [
        {"prefab": prefab, "shipId": ship_id, "skinId": skin_id,
         "registeredPrefab": next((row.get("prefab") for row in dock
                                    if row.get("mode") == "spine" and
                                    str(row.get("shipId")) == ship_id and str(row.get("skinId")) == skin_id), None)}
        for prefab, ship_id, skin_id in sorted(expected - actual)
        if (ship_id, skin_id) in actual_ids
    ]
    report["newResourceBytes"] = sum(item.get("resourceBytes", 0) for item in report.get("items", []))
    temporary = path.with_suffix(".json.part")
    temporary.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def process_item(item: dict[str, Any], adb: str, serial: str, UnityPy: Any,
                 runtime_path: Path, source_cache: Path) -> dict[str, Any]:
    prefab = item["bundlePrefab"]
    matches = item.get("jpSkins", [])
    if not matches:
        return {"prefab": prefab, "status": "skipped", "reason": "no_exact_jp_skin_mapping", "jpSkins": []}
    resource = item.get("resourceBundle")
    if not resource:
        return {"prefab": prefab, "status": "skipped", "reason": "no_same_name_resource_bundle",
                "jpSkins": matches}
    target = PACKAGE_ROOT / prefab
    hashes = {"prefabMd5": item["prefabBundle"]["md5"], "resourceMd5": resource["md5"]}
    ready, current = package_is_ready(target, hashes)
    if ready and current:
        parsed = validate_with_runtime(target, current, runtime_path)
        return {"prefab": prefab, "status": "ready", "resumed": True, "reason": None,
                "jpSkins": matches, "package": current, "runtime": parsed,
                "resourceBytes": sum(path.stat().st_size for path in target.rglob("*") if path.is_file())}

    source_dir = source_cache / prefab
    prefab_path = pull_verified_bundle(adb, serial, prefab, "", item["prefabBundle"], source_dir)
    resource_path = pull_verified_bundle(adb, serial, prefab, "_res", resource, source_dir)
    stage = PACKAGE_ROOT / f".{prefab}.staging"
    if stage.exists():
        shutil.rmtree(stage)
    stage.mkdir(parents=True)
    try:
        package = extract_package(UnityPy, prefab_path, resource_path, stage, prefab, matches, hashes)
        parsed = validate_with_runtime(stage, package, runtime_path)
        package["runtimeValidation"] = parsed
        (stage / "spine-package.json").write_text(
            json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        if target.exists():
            existing_ready, _ = package_is_ready(target, hashes)
            if existing_ready:
                shutil.rmtree(stage)
            else:
                raise FileExistsError(f"Target package exists but is not owned or valid: {target}")
        else:
            os.replace(stage, target)
    except Exception:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    finally:
        del prefab_path, resource_path
        gc.collect()
    final = json.loads((target / "spine-package.json").read_text(encoding="utf-8"))
    size = sum(path.stat().st_size for path in target.rglob("*") if path.is_file())
    shutil.rmtree(source_dir, ignore_errors=True)
    return {"prefab": prefab, "status": "ready", "resumed": False, "reason": None,
            "jpSkins": matches, "package": final, "runtime": parsed, "resourceBytes": size}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--all", action="store_true", help="process the full ALR-071 inventory")
    parser.add_argument("--select", nargs="+", help="process selected bundle prefab names")
    parser.add_argument("--dry-run", action="store_true", help="show candidates without pulling bundles")
    parser.add_argument("--adb-path")
    parser.add_argument("--serial", default="192.168.1.149:5555")
    parser.add_argument("--research-root", type=Path, default=Path(r"C:\Projects\AzurLaneResearch"))
    args = parser.parse_args(argv)
    if not args.all and not args.select:
        parser.error("use --all or --select")
    if not INVENTORY.is_file():
        parser.error(f"ALR-071 inventory is missing: {INVENTORY}")
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8"))
    entries = inventory["entries"]
    if args.select:
        selected = set(args.select)
        unknown = selected - {entry["bundlePrefab"] for entry in entries}
        if unknown:
            parser.error(f"prefabs are absent from inventory: {', '.join(sorted(unknown))}")
        entries = [entry for entry in entries if entry["bundlePrefab"] in selected]
    print(f"Inventory prefabs selected: {len(entries)}")
    for item in entries:
        print(f"{item['bundlePrefab']}\tJP={len(item.get('jpSkins', []))}\tres={bool(item.get('resourceBundle'))}")
    if args.dry_run:
        return 0

    adb = find_adb(args.adb_path)
    UnityPy = load_unitypy(args.research_root)
    if not RUNTIME_PATH.is_file():
        raise FileNotFoundError(f"Local Spine 3.8.99 runtime is missing: {RUNTIME_PATH}")
    PACKAGE_ROOT.mkdir(parents=True, exist_ok=True)
    source_cache = ASSETS / "spine-source-cache"
    report = read_report(REPORT_PATH)
    existing_by_prefab = {item["prefab"]: item for item in report.get("items", [])}
    started = time.time()
    for index, item in enumerate(entries, 1):
        prefab = item["bundlePrefab"]
        if prefab in existing_by_prefab and existing_by_prefab[prefab].get("status") in ("ready", "skipped"):
            prior = existing_by_prefab[prefab]
            if prior.get("status") == "ready":
                okay, package = package_is_ready(PACKAGE_ROOT / prefab,
                    {"prefabMd5": item["prefabBundle"]["md5"], "resourceMd5": item.get("resourceBundle", {}).get("md5")})
                if okay and package:
                    print(f"[{index}/{len(entries)}] {prefab}: already ready")
                    continue
            elif prior.get("status") == "skipped":
                print(f"[{index}/{len(entries)}] {prefab}: previously skipped")
                continue
        print(f"[{index}/{len(entries)}] {prefab}: extracting", flush=True)
        try:
            result = process_item(item, adb, args.serial, UnityPy, RUNTIME_PATH, source_cache)
        except Exception as error:
            result = {"prefab": prefab, "status": "failed", "reason": f"{type(error).__name__}: {error}",
                      "jpSkins": item.get("jpSkins", [])}
            print(f"  FAILED {result['reason']}", flush=True)
        else:
            print(f"  {result['status']} layers={len(result.get('package', {}).get('layers', []))} "
                  f"skinIds={len(result.get('jpSkins', []))}", flush=True)
        existing_by_prefab[prefab] = result
        report["items"] = sorted(existing_by_prefab.values(), key=lambda row: row["prefab"])
        save_report(REPORT_PATH, report)
        if result.get("status") == "ready":
            _, registered = rebuild_catalogs(report["items"])
            result["registeredSkinIds"] = [skin["skinId"] for skin in result["jpSkins"]]
            report["items"] = sorted(existing_by_prefab.values(), key=lambda row: row["prefab"])
            report["dockEntries"] = sum(1 for row in json.loads(DOCK_PATH.read_text(encoding="utf-8"))
                                        if row.get("mode") == "spine")
            report["runtime"] = "3.8.99"
            save_report(REPORT_PATH, report)
        gc.collect()
    report["elapsedSeconds"] = round(time.time() - started, 1)
    report["orphanResources"] = inventory.get("pairingExceptions", {}).get("resourceBundlesWithoutSameNamePrefab", [])
    report["sourceCount"] = len(entries)
    report["finalStatusCounts"] = {
        status: sum(item.get("status") == status for item in report["items"])
        for status in ("ready", "skipped", "failed")
    }
    if report["finalStatusCounts"].get("ready", 0):
        dock_total, registered = rebuild_catalogs(report["items"])
        report["dockEntryTotal"] = dock_total
        report["skinIdsRegistered"] = registered
        report["registeredSpineSkinIds"] = sum(
            1 for row in json.loads(DOCK_PATH.read_text(encoding="utf-8"))
            if row.get("mode") == "spine"
        )
    save_report(REPORT_PATH, report)
    return 0 if report["finalStatusCounts"].get("failed", 0) == 0 else 2


if __name__ == "__main__":
    raise SystemExit(main())
