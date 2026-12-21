"""Prepare a small offline JP static-skin and voice viewer prototype."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
OUTPUT = ASSETS / "static-skin-catalog.json"
IMAGE_DIR = ASSETS / "static-skins" / "images"
AUDIO_DIR = ASSETS / "static-skins" / "audio"
DATA_BASE = "https://data.nagami.moe"
ASSET_BASE = "https://azlassets.nagami.moe"
GITHUB_API = "https://api.github.com/repos/AzurLaneTools/AzurLaneData/commits/main"
RAW_BASE = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/{revision}/JP/ShareCfg/ship_skin_template.json"
HEADERS = {"User-Agent": "ALR-057 local JP skin preparation", "Referer": "https://azurlane.nagami.moe"}
MAX_IMAGE_BYTES = 48 * 1024 * 1024
MAX_AUDIO_BYTES = 24 * 1024 * 1024
SAMPLE_SHIPS = ("10000", "10102", "10117")


def request_bytes(url: str, limit: int) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as response:
        declared = response.headers.get("Content-Length")
        if declared and int(declared) > limit:
            raise ValueError(f"resource exceeds size limit: {url}")
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"resource exceeds size limit: {url}")
    return data


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".part", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        os.replace(temp_name, path)
    finally:
        if os.path.exists(temp_name):
            os.remove(temp_name)


def valid_image(data: bytes) -> bool:
    return data.startswith(b"\x89PNG\r\n\x1a\n") or data.startswith(b"\xff\xd8\xff")


def valid_ogg(data: bytes) -> bool:
    return data.startswith(b"OggS")


def load_source() -> tuple[list[dict], str]:
    info = json.loads(request_bytes(GITHUB_API, 1024 * 1024))
    revision = info.get("sha")
    if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("JP skin source did not provide a commit SHA")
    data = json.loads(request_bytes(RAW_BASE.format(revision=revision), 64 * 1024 * 1024))
    if not isinstance(data, dict):
        raise ValueError("JP ship_skin_template is not an object")
    return list(data.values()), revision


def prepare(ship_ids: tuple[str, ...] = SAMPLE_SHIPS, download: bool = True) -> dict:
    rows, revision = load_source()
    selected = set(ship_ids)
    ships: dict[str, dict] = {}
    skin_rows = [row for row in rows if isinstance(row, dict) and str(row.get("ship_group")) in selected]
    for row in sorted(skin_rows, key=lambda x: (str(x["ship_group"]), int(x["id"]))):
        ship_id = str(row["ship_group"])
        skin_id = str(row["id"])
        painting = row.get("painting")
        if not isinstance(painting, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", painting):
            continue
        ship = ships.setdefault(ship_id, {"shipId": ship_id, "name": "", "skins": []})
        if not ship["name"] or row.get("group_index") == 0:
            ship["name"] = row.get("name") or ship["name"]
        image_rel = f"assets/static-skins/images/{painting}.png"
        image_url = f"{ASSET_BASE}/JP/painting/{painting}.png"
        skin = {
            "skinId": skin_id,
            "name": row.get("name") or f"Skin {skin_id}",
            "painting": painting,
            "imagePath": image_rel,
            "imageSource": image_url,
            "kind": "live2d" if bool(row.get("l2d_animations")) else "static",
            "voices": [],
        }
        try:
            metadata = json.loads(request_bytes(f"{DATA_BASE}/voices/JP/{skin_id}.json", 2 * 1024 * 1024))
        except (OSError, ValueError, urllib.error.URLError):
            metadata = {}
        for voice_key, value in metadata.items() if isinstance(metadata, dict) else []:
            if not isinstance(value, dict) or not isinstance(value.get("cue"), str):
                continue
            cue = value["cue"]
            if not re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", cue):
                continue
            audio_rel = f"assets/static-skins/audio/{cue}.ogg"
            audio_url = f"{ASSET_BASE}/JP/voicelines/{cue}.ogg"
            voice = {"key": voice_key, "text": value.get("text", ""), "cue": cue, "audioPath": audio_rel, "audioSource": audio_url}
            if download:
                try:
                    audio_path = ROOT / audio_rel
                    if not (audio_path.is_file() and valid_ogg(audio_path.read_bytes()[:4])):
                        audio_data = request_bytes(audio_url, MAX_AUDIO_BYTES)
                        if not valid_ogg(audio_data):
                            continue
                        atomic_write(audio_path, audio_data)
                    voice["available"] = True
                    voice["sha256"] = hashlib.sha256(audio_path.read_bytes()).hexdigest()
                except (OSError, ValueError, urllib.error.URLError):
                    continue
            skin["voices"].append(voice)
        if download:
            image_path = ROOT / image_rel
            try:
                if not (image_path.is_file() and valid_image(image_path.read_bytes()[:8])):
                    image_data = request_bytes(image_url, MAX_IMAGE_BYTES)
                    if not valid_image(image_data):
                        raise ValueError("painting response is not PNG/JPEG")
                    atomic_write(image_path, image_data)
                image_bytes = image_path.read_bytes()
                skin["imageBytes"] = len(image_bytes)
                skin["imageSha256"] = hashlib.sha256(image_bytes).hexdigest()
                skin["imageAvailable"] = True
            except (OSError, ValueError, urllib.error.URLError):
                skin["imageAvailable"] = False
        ship["skins"].append(skin)
    result = {
        "schemaVersion": 1,
        "source": {
            "skinCatalog": f"https://github.com/AzurLaneTools/AzurLaneData/blob/{revision}/JP/ShareCfg/ship_skin_template.json",
            "voiceMetadata": f"{DATA_BASE}/voices/JP/<skinId>.json",
            "painting": f"{ASSET_BASE}/JP/painting/<painting>.png",
            "voiceAudio": f"{ASSET_BASE}/JP/voicelines/<cue>.ogg",
            "revision": revision,
        },
        "ships": list(ships.values()),
    }
    if download:
        atomic_write(OUTPUT, json.dumps(result, ensure_ascii=False, indent=2).encode("utf-8"))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ships", nargs="+", default=list(SAMPLE_SHIPS))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    result = prepare(tuple(args.ships), not args.dry_run)
    skins = [skin for ship in result["ships"] for skin in ship["skins"]]
    print(f"ships={len(result['ships'])} skins={len(skins)} live2d_skins={sum(s['kind']=='live2d' for s in skins)} static_skins={sum(s['kind']=='static' for s in skins)} images={sum(bool(s.get('imageAvailable')) for s in skins)} voices={sum(len(s['voices']) for s in skins)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
