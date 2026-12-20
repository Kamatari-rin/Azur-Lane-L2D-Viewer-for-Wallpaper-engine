
from __future__ import annotations
import argparse
import json
import os
import tempfile
import urllib.error
import urllib.request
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


def fetch_png(url: str, destination: Path) -> int:
    request = urllib.request.Request(url, headers={"User-Agent": "AzurLaneResearch Dock asset preparation"})
    with urllib.request.urlopen(request, timeout=25) as response:
        data = response.read()
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("response is not a PNG")
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=destination.name + ".", suffix=".part", dir=destination.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        os.replace(temporary, destination)
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)
    return len(data)


def prepare(ships: list[str], dry_run: bool = False) -> dict:
    manifest = {"origin": BASE_URL, "ships": {}}
    for ship_id in ships:
        spec = DECORATIONS[ship_id]
        record = {"shipName": spec["shipName"], "files": {}}
        for key, route in OUTPUT_NAMES.items():
            relative = spec[key]
            destination = ASSETS_DIR / ship_id / route
            url = BASE_URL + "/" + spec[key]
            if dry_run:
                record["files"][key] = {"url": url, "path": str(destination.relative_to(ASSETS_DIR)), "status": "planned"}
                continue
            try:
                size = fetch_png(url, destination)
                record["files"][key] = {"url": url, "path": str(destination.relative_to(ASSETS_DIR)), "bytes": size, "status": "ready"}
            except (OSError, urllib.error.URLError, ValueError) as error:
                record["files"][key] = {"url": url, "path": str(destination.relative_to(ASSETS_DIR)), "status": "missing", "error": str(error)}
        manifest["ships"][ship_id] = record
    if not dry_run:
        ASSETS_DIR.mkdir(parents=True, exist_ok=True)
        (ASSETS_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Prepare the two confirmed Nagami Dock decoration packages.")
    parser.add_argument("--ships", nargs="+", choices=sorted(DECORATIONS), default=sorted(DECORATIONS))
    parser.add_argument("--dry-run", action="store_true", help="List routes without downloading files")
    args = parser.parse_args(argv)
    manifest = prepare(args.ships, args.dry_run)
    for ship_id, record in manifest["ships"].items():
        statuses = [value["status"] for value in record["files"].values()]
        print(f"{ship_id} {record['shipName']}: {', '.join(statuses)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
