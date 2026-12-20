
from __future__ import annotations
import argparse
import json
import os
import tempfile
import urllib.error
import urllib.request
import hashlib
import re
from pathlib import Path

BASE_URL = "https://azurlane.nagami.moe"
ASSETS_DIR = Path(__file__).resolve().parent / "assets" / "dock-ui"
DECORATIONS = {
    "69902": {
        "shipName": "Napoli",
        "rarity": "shiprarity/6s.png",
        "shipframe": "shipframe/5_0.png",
        "shipbg": "shipbg/star_level_card_5_0.png",
        "class": "shiptype/zhongxun.png",
        "faction": "equips/nationicon/RN.png",
    },
    "960003": {
        "shipName": "Golden Hind",
        "rarity": "shiprarity/5s.png",
        "shipframe": "shipframe/4.png",
        "shipbg": "shipbg/star_level_card_4.png",
        "class": "shiptype/fengfanv.png",
        "faction": "equips/nationicon/MOT.png",
    },
}
OUTPUT_NAMES = {"rarity": "rarity.png", "shipframe": "shipframe.png",
                "shipbg": "shipbg.png", "class": "class.png", "faction": "faction.png"}
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_PNG_BYTES = 64 * 1024 * 1024
HULL_ROUTES = {"1": "quzhu", "2": "qingxun", "3": "zhongxun", "4": "zhanlie", "5": "zhanlie", "6": "hangmu", "7": "hangmu", "8": "qianting", "10": "hangzhan", "12": "weixiu", "13": "zhongpao", "17": "qianmu", "18": "chaoxun", "19": "yunshu", "22": "fengfans", "23": "fengfanv", "24": "fengfanm"}
NATION_ROUTES = {"1": "USS", "2": "HMS", "3": "IJN", "4": "KMS", "5": "ROC", "6": "RN", "7": "SN", "8": "MNF", "9": "FFNF", "11": "UNI", "12": "UNI", "96": "MOT", "97": "UNI", "98": "UNI"}


def metadata_spec(row: dict) -> tuple[str, dict] | None:
    """Convert one JP metadata row into confirmed Nagami route conventions."""
    group_id = row.get("groupId")
    rarity = row.get("rarity")
    if group_id is None or rarity is None:
        return None
    hull = str(row.get("hullType"))
    nation = str(row.get("nationality"))
    hull_route = HULL_ROUTES.get(hull)
    nation_route = NATION_ROUTES.get(nation)
    try:
        rarity_number = int(rarity)
    except (TypeError, ValueError):
        return None
    frame_level = str(max(1, rarity_number - 1))
    handbook = str(row.get("handbookType", ""))
    suffix = "_0" if handbook == "2" else "_1" if handbook == "3" else ""
    frame_route = f"shipframe/{frame_level}{suffix}.png"
    background_route = f"shipbg/star_level_card_{frame_level}{suffix}.png"
    spec = {
        "shipName": str(row.get("name") or group_id),
        "_rarity": rarity_number,
        "rarity": f"shiprarity/{rarity_number}s.png",
        "shipframe": frame_route,
        "shipbg": background_route,
    }
    if hull_route:
        spec["class"] = f"shiptype/{hull_route}.png"
    if nation_route:
        spec["faction"] = f"equips/nationicon/{nation_route}.png"
    return str(group_id), spec


def load_metadata(path: Path, catalog_path: Path | None = None, selected: set[str] | None = None) -> dict[str, dict]:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    rows = data.values() if isinstance(data, dict) else data
    if catalog_path is None:
        catalog_path = Path(__file__).resolve().parent / "assets" / "dock-catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8-sig"))
    installed = {str(row["shipId"]) for row in catalog if isinstance(row, dict) and row.get("shipId") is not None}
    installed &= selected if selected else installed
    result = {}
    for row in rows:
        if isinstance(row, dict):
            if "groupId" not in row and row.get("id") is not None and row.get("type") is not None:
                # AzurLaneData's JP ship_data_statistics uses skin IDs as keys.
                # Its stable group ID is the leading five digits of that ID.
                row = {**row, "groupId": str(row["id"])[:-1], "hullType": row.get("type")}
            item = metadata_spec(row)
            if item and item[0] in installed:
                result[item[0]] = item[1]
    return result


def shared_path(route: str) -> Path:
    digest = hashlib.sha1(route.encode("utf-8")).hexdigest()[:12]
    return ASSETS_DIR / "shared" / f"{digest}_{Path(route).name}"


def valid_png(path: Path) -> bool:
    """Accept only a bounded PNG with a non-empty IHDR and terminal IEND."""
    try:
        if not path.is_file() or path.stat().st_size < 33 or path.stat().st_size > MAX_PNG_BYTES:
            return False
        data = path.read_bytes()
        if not data.startswith(PNG_SIGNATURE) or not data.endswith(b"IEND\xaeB`\x82"):
            return False
        if data[8:12] != b"\x00\x00\x00\r" or data[12:16] != b"IHDR":
            return False
        width = int.from_bytes(data[16:20], "big")
        height = int.from_bytes(data[20:24], "big")
        return width > 0 and height > 0
    except (OSError, ValueError):
        return False


def fetch_png(url: str, destination: Path) -> int:
    if valid_png(destination):
        return destination.stat().st_size
    request = urllib.request.Request(url, headers={"User-Agent": "AzurLaneResearch Dock asset preparation"})
    with urllib.request.urlopen(request, timeout=25) as response:
        data = response.read()
    if len(data) > MAX_PNG_BYTES or not data.startswith(PNG_SIGNATURE):
        raise ValueError("response is not a PNG")
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=destination.name + ".", suffix=".part", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        if not valid_png(Path(temporary)):
            raise ValueError("response is not a valid PNG")
        os.replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    return len(data)


def prepare(ships: list[str], dry_run: bool = False, metadata: dict[str, dict] | None = None) -> dict:
    manifest = {"origin": BASE_URL, "ships": {}}
    specs = metadata if metadata is not None else {ship_id: DECORATIONS[ship_id] for ship_id in ships}
    route_results = {}
    for ship_id, spec in specs.items():
        record = {"shipName": spec["shipName"], "files": {}}
        resource_names = OUTPUT_NAMES if metadata is None else {key: value for key, value in OUTPUT_NAMES.items() if key != "rarity"}
        for key, route in resource_names.items():
            if key not in spec:
                record["files"][key] = {"status": "skipped", "error": "metadata unavailable"}
                continue
            candidates = [spec[key]]
            if metadata and key in {"shipframe", "shipbg"}:
                candidates.append(re.sub(r"_(?:0|1)(?=\.png$)", "", spec[key]))
            relative = candidates[0]
            destination = shared_path(relative) if metadata else ASSETS_DIR / ship_id / route
            url = BASE_URL + "/" + relative
            if dry_run:
                record["files"][key] = {"url": url, "path": str(destination.relative_to(ASSETS_DIR)), "status": "planned"}
                continue
            errors = []
            for relative in candidates:
                destination = shared_path(relative) if metadata else ASSETS_DIR / ship_id / route
                url = BASE_URL + "/" + relative
                if metadata and relative in route_results:
                    cached_result = route_results[relative]
                    record["files"][key] = dict(cached_result)
                    break
                try:
                    was_valid = valid_png(destination)
                    size = fetch_png(url, destination)
                    status = "cached" if was_valid else "ready"
                    result = {"url": url, "path": str(destination.relative_to(ASSETS_DIR)), "bytes": size, "status": status}
                    record["files"][key] = result
                    if metadata:
                        route_results[relative] = result
                    break
                except (OSError, urllib.error.URLError, ValueError) as error:
                    errors.append(str(error))
            else:
                result = {"status": "error", "error": "; ".join(errors)}
                record["files"][key] = result
                if metadata:
                    route_results[relative] = result
        manifest["ships"][ship_id] = record
    if not dry_run:
        ASSETS_DIR.mkdir(parents=True, exist_ok=True)
        (ASSETS_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        if metadata is not None:
            decorations = {ship_id: {key: "assets/dock-ui/" + file_info["path"].replace("\\", "/") for key, file_info in record["files"].items()
                                     if file_info.get("status") in {"ready", "cached"} and file_info.get("path")}
                           for ship_id, record in manifest["ships"].items()}
            (ASSETS_DIR.parent / "dock-decorations.json").write_text(json.dumps(decorations, ensure_ascii=False, indent=2), encoding="utf-8")
            ship_metadata = {ship_id: {"name": spec.get("shipName", ship_id), "rarity": spec.get("_rarity")}
                             for ship_id, spec in specs.items() if spec.get("_rarity") is not None}
            (ASSETS_DIR.parent / "dock-ship-meta.json").write_text(json.dumps(ship_metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Prepare local Nagami Dock decoration resources.")
    parser.add_argument("--ships", nargs="+", default=sorted(DECORATIONS), help="Ship IDs for legacy mode or metadata subset")
    parser.add_argument("--metadata", type=Path, help="JP metadata JSON with groupId, name, rarity, hullType and nationality")
    parser.add_argument("--limit", type=int, help="Limit metadata preparation to the first installed groups")
    parser.add_argument("--dry-run", action="store_true", help="List routes without downloading files")
    args = parser.parse_args(argv)
    selected = set(args.ships) if args.metadata and args.ships != sorted(DECORATIONS) else None
    metadata = load_metadata(args.metadata, selected=selected) if args.metadata else None
    if metadata is not None and args.limit:
        metadata = dict(list(metadata.items())[:max(0, args.limit)])
    manifest = prepare(args.ships, args.dry_run, metadata)
    if args.metadata:
        raw = json.loads(args.metadata.read_text(encoding="utf-8-sig"))
        total = len(raw) if isinstance(raw, list) else len(raw.values()) if isinstance(raw, dict) else 0
        catalog = json.loads((Path(__file__).resolve().parent / "assets" / "dock-catalog.json").read_text(encoding="utf-8-sig"))
        installed = {str(row["shipId"]) for row in catalog if isinstance(row, dict) and row.get("shipId") is not None}
        routes = {spec[key] for spec in (metadata or {}).values() for key in spec if key in OUTPUT_NAMES}
        print(f"metadata: installed={len(installed)} matched={len(metadata or {})} unmatched={len(installed - set(metadata or {}))} source_records={total} unique_routes={len(routes)}")
    for ship_id, record in manifest["ships"].items():
        statuses = [value["status"] for value in record["files"].values()]
        print(f"{ship_id} {record['shipName']}: {', '.join(statuses)}")
    failed = any(file_info["status"] == "error" for record in manifest["ships"].values() for file_info in record["files"].values())
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
