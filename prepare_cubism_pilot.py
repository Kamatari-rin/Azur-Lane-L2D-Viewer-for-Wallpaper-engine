"""Validate the bounded Cubism JP pilot against the generated local catalogs."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath

from prepare_full_dock import png_dimensions

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
PILOT = (
    ("69902", "699021", "nabulesi_2", "napoli_dreamy_night"),
    ("31901", "319013", "jianye_4", "kashino_robust_floral_strings"),
    ("40501", "405013", "bisimai_4", "bismarck_unpacked_surprise"),
    ("60302", "603021", "zhala_2", "zara_poolside_coincidence"),
    ("20603", "206033", "dujiaoshou_4", "unicorn_long_awaited_date"),
)


def digest(path: Path) -> str:
    result = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(block)
    return result.hexdigest()


def check(assets: Path = ASSETS) -> dict:
    static = json.loads((assets / "static-skin-catalog.json").read_bytes())
    docks = json.loads((assets / "dock-catalog.json").read_bytes())
    rows = {(str(ship["shipId"]), str(skin["skinId"])): (ship, skin)
            for ship in static["ships"] for skin in ship["skins"]}
    dock = {(str(item["shipId"]), str(item["skinId"])): item for item in docks}
    result = {"schemaVersion": 1, "models": [], "failures": []}
    for ship, skin_id, code, folder in PILOT:
        row = {"shipId": ship, "skinId": skin_id, "skinCode": code,
               "folder": folder, "status": "unavailable", "files": 0, "motionGroups": 0}
        try:
            source = assets / folder
            meta_path = source / "meta.json"
            origin_path = source / ".jp-origin.json"
            meta = json.loads(meta_path.read_bytes())
            origin = json.loads(origin_path.read_bytes())
            model_path = source / f"{folder}.model3.json"
            model = json.loads(model_path.read_bytes())
            refs = model["FileReferences"]
            moc = PurePosixPath(refs["Moc"])
            if (meta.get("skinId") != skin_id or meta.get("shipId") != ship or
                    meta.get("skinCode") != code or origin.get("skinId") != skin_id or
                    origin.get("skinCode") != code or origin.get("region") != "JP" or
                    model.get("Name") != code or moc.name != f"{code}.moc3"):
                raise ValueError("skinId, prefab and model metadata do not agree")
            files = [model_path, source / moc, source / refs["Physics"]]
            for index, reference in enumerate(refs["Textures"]):
                texture = PurePosixPath(reference)
                if len(texture.parts) != 2 or texture.parts[0] != "textures" or texture.suffix.lower() != ".png":
                    raise ValueError("unsafe texture reference")
                texture_path = source.joinpath(*texture.parts)
                if not png_dimensions(texture_path.read_bytes()):
                    raise ValueError(f"invalid texture {texture}")
                files.append(texture_path)
            motions = refs.get("Motions", {})
            if not motions or not any(group.casefold() == "idle" for group in motions):
                raise ValueError("model has no idle motion group")
            for group, entries in motions.items():
                if not isinstance(entries, list) or not entries:
                    raise ValueError(f"invalid motion group {group}")
                for entry in entries:
                    relative = PurePosixPath(entry["File"])
                    if (relative.is_absolute() or any(part in ("", ".", "..") for part in relative.parts)
                            or relative.suffix.lower() != ".json" or not relative.parts[0] == "motions"):
                        raise ValueError("unsafe motion reference")
                    motion_path = source.joinpath(*relative.parts)
                    motion = json.loads(motion_path.read_bytes())
                    if not isinstance(motion.get("Meta", {}).get("Duration"), (int, float)) or motion["Meta"]["Duration"] <= 0:
                        raise ValueError(f"invalid motion {group}")
                    files.append(motion_path)
            physics = json.loads((source / refs["Physics"]).read_bytes())
            if physics.get("Version") != 3:
                raise ValueError("unsupported physics version")
            if any(not path.is_file() or not path.stat().st_size for path in files):
                raise ValueError("model package has missing or empty files")
            key = ship, skin_id
            if key not in rows or rows[key][1].get("animationPrefab") != code:
                raise ValueError("current JP catalog prefab mismatch")
            item = dock.get(key)
            if not item or item["folder"] != folder:
                raise ValueError("Dock skin registration mismatch")
            row.update(status="ready", name=rows[key][1]["name"], files=len(set(files)),
                       motionGroups=len(motions), motionFiles=sum(len(x) for x in motions.values()),
                       textures=len(refs["Textures"]), mocBytes=(source / moc).stat().st_size,
                       sha256={path.relative_to(source).as_posix(): digest(path)
                               for path in (source / moc, source / refs["Physics"])})
        except (KeyError, OSError, ValueError, TypeError, json.JSONDecodeError) as error:
            row["reason"] = str(error)
            result["failures"].append({"shipId": ship, "skinId": skin_id, "reason": str(error)})
        result["models"].append(row)
    result["ready"] = sum(row["status"] == "ready" for row in result["models"])
    result["failed"] = len(result["failures"])
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="only print the local validation result")
    args = parser.parse_args()
    result = check()
    if not args.check:
        target = ASSETS / "cubism-pilot-report.json"
        payload = (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode()
        if target.exists() and target.read_bytes() != payload:
            print(f"Refusing to replace changed local report: {target}")
            return 1
        if not target.exists():
            target.write_bytes(payload)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return int(bool(result["failed"]))


if __name__ == "__main__":
    raise SystemExit(main())
