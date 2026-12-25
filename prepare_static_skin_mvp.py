"""Prepare a small offline JP static-skin and voice viewer prototype."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import struct
import tempfile
import urllib.error
import urllib.request
import zlib
from pathlib import Path

from prepare_full_dock import png_dimensions

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
OUTPUT = ASSETS / "static-skin-catalog.json"
STATIC_FALLBACK_SKIN_IDS = {
    "101170", "201210", "301050", "301160", "312010", "317020", "401230",
}
DATA_BASE = "https://data.nagami.moe"
ASSET_BASE = "https://azlassets.nagami.moe"
GITHUB_API = "https://api.github.com/repos/AzurLaneTools/AzurLaneData/commits/main"
RAW_BASE = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneData/{revision}/JP/ShareCfg/ship_skin_template.json"
ACTIVE_LUA_API = "https://api.github.com/repos/AzurLaneTools/AzurLaneLuaScripts/commits/main"
ACTIVE_LUA_BASE = "https://raw.githubusercontent.com/AzurLaneTools/AzurLaneLuaScripts/{revision}/JP/sharecfgdata/ship_skin_template.lua"
HEADERS = {"User-Agent": "ALR-057 local JP skin preparation", "Referer": "https://azurlane.nagami.moe"}
MAX_IMAGE_BYTES = 512 * 1024 * 1024
MAX_DOCK_ICON_BYTES = 8 * 1024 * 1024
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
    return len(data) <= MAX_IMAGE_BYTES and png_dimensions(data, max_decoded_bytes=MAX_IMAGE_BYTES) is not None


def dock_icon_dimensions(data: bytes) -> tuple[int, int] | None:
    """Accept only complete, transparent original JP shipyard icons."""
    if len(data) > MAX_DOCK_ICON_BYTES or len(data) < 26 or data[25] != 6:
        return None
    dimensions = png_dimensions(data, require_transparency=True)
    return dimensions if dimensions == (216, 288) else None


_REVERSE_BITS = bytes(int(f"{n:08b}"[::-1], 2) for n in range(256))


def valid_ogg(data: bytes) -> bool:
    """Check Vorbis identification and complete Ogg page boundaries through EOS."""
    if len(data) > MAX_AUDIO_BYTES or not data.startswith(b"OggS\x00\x02"):
        return False

    def checksum(page: bytes) -> int:
        # Ogg uses the non-reflected CRC-32 polynomial with no initial/final XOR.
        raw = page[:22] + bytes(4) + page[26:]
        crc = zlib.crc32(raw.translate(_REVERSE_BITS), 0xffffffff) ^ 0xffffffff
        return int.from_bytes(crc.to_bytes(4, "little").translate(_REVERSE_BITS), "big")

    offset = 0
    serial = None
    sequence = 0
    while offset + 27 <= len(data):
        if data[offset:offset + 5] != b"OggS\x00":
            return False
        body = offset + 27 + data[offset + 26]
        end = body + sum(data[offset + 27:body])
        if end > len(data) or end <= offset:
            return False
        page = data[offset:end]
        if struct.unpack("<I", page[22:26])[0] != checksum(page):
            return False
        page_serial = struct.unpack("<I", page[14:18])[0]
        page_sequence = struct.unpack("<I", page[18:22])[0]
        if serial is None:
            serial = page_serial
            if not (page[5] & 2) or not data.startswith(b"\x01vorbis", body):
                return False
        if page_serial != serial or page_sequence != sequence:
            return False
        sequence += 1
        if page[5] & 4:
            return offset > 0 and end == len(data)
        offset = end
    return False


def local_media(path, url, limit, validate):
    if path.is_file() and path.stat().st_size <= limit:
        data = path.read_bytes()
        if validate(data):
            return data
    data = request_bytes(url, limit)
    if not validate(data):
        raise ValueError(f"Invalid media from {url}")
    atomic_write(path, data)
    return data


def parse_targeted_lua_rows(source: str, skin_ids: set[str]) -> list[dict]:
    rows = []
    for skin_id in sorted(skin_ids):
        if not re.fullmatch(r"\d+", skin_id):
            continue
        match = re.search(r"_G\.pg\.base\.ship_skin_template\[" + re.escape(skin_id) + r"\]\s*=\s*\{(.*?)(?=\n\})", source, re.S)
        if not match:
            continue
        block = match.group(1)

        def field(name):
            value = re.search(r'^\s*' + re.escape(name) + r'\s*=\s*(?:"((?:\\.|[^"])*)"|(-?\d+))\s*,?\s*$',
                              block, re.M)
            if not value:
                return None
            return value.group(1).replace('\\"', '"') if value.group(1) is not None else int(value.group(2))

        row = {name: field(name) for name in
               ("id", "ship_group", "name", "painting", "prefab", "group_index", "skin_type", "l2d_animations")}
        if (str(row.get("id")) == skin_id and row.get("ship_group") is not None and
                all(row.get(name) is not None for name in ("name", "painting", "prefab", "group_index", "skin_type"))):
            rows.append(row)
    return rows


def load_targeted_lua_rows(skin_ids: set[str]) -> tuple[list[dict], str]:
    info = json.loads(request_bytes(ACTIVE_LUA_API, 1024 * 1024))
    revision = info.get("sha")
    if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Active JP Lua source did not provide a commit SHA")
    source = request_bytes(ACTIVE_LUA_BASE.format(revision=revision), 16 * 1024 * 1024).decode("utf-8")
    rows = parse_targeted_lua_rows(source, skin_ids)
    if {str(row["id"]) for row in rows} != skin_ids:
        missing = ", ".join(sorted(skin_ids - {str(row["id"]) for row in rows}))
        raise ValueError(f"Active JP Lua source has no exact records for skin IDs: {missing}")
    return rows, revision


def load_source(skin_ids: set[str] | None = None) -> tuple[list[dict], str]:
    info = json.loads(request_bytes(GITHUB_API, 1024 * 1024))
    revision = info.get("sha")
    if not isinstance(revision, str) or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("JP skin source did not provide a commit SHA")
    data = json.loads(request_bytes(RAW_BASE.format(revision=revision), 64 * 1024 * 1024))
    if not isinstance(data, dict):
        raise ValueError("JP ship_skin_template is not an object")
    rows = list(data.values())
    if skin_ids:
        found = {str(row.get("id")) for row in rows if isinstance(row, dict)}
        missing = skin_ids - found
        if missing:
            targeted, lua_revision = load_targeted_lua_rows(missing)
            rows.extend(targeted)
            revision = f"lua:{lua_revision}|base:{revision}"
    return rows, revision


def skin_record(row: dict) -> dict:
    skin_id = str(row["id"])
    painting = row["painting"]
    image_rel = f"assets/static-skins/images/{painting}.png"
    image_url = f"{ASSET_BASE}/JP/painting/{painting}.png"
    portrait_rel = f"assets/static-skins/dock-icons/{painting}.png"
    portrait_url = f"{ASSET_BASE}/JP/shipyardicon/{painting}.png"
    return {
        "skinId": skin_id,
        "name": row.get("name") or f"Skin {skin_id}",
        "painting": painting,
        "imagePath": image_rel,
        "imageSource": image_url,
        "dockPortraitPath": portrait_rel,
        "dockPortraitSource": portrait_url,
        "dockPortraitAvailable": False,
        "kind": "live2d" if bool(row.get("l2d_animations")) else "static",
        "staticFallback": skin_id in STATIC_FALLBACK_SKIN_IDS,
        "isDefault": row.get("group_index") == 0,
        "voices": [],
    }


def voice_records(metadata):
    for voice_key, value in metadata.items() if isinstance(metadata, dict) else []:
        if not isinstance(value, dict) or not isinstance(value.get("cue"), str):
            continue
        cue = value["cue"]
        if not re.fullmatch(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*", cue):
            continue
        audio_rel = f"assets/static-skins/audio/{cue}.ogg"
        audio_url = f"{ASSET_BASE}/JP/voicelines/{cue}.ogg"
        voice = {"key": voice_key, "text": value.get("text", ""), "cue": cue, "audioPath": audio_rel, "audioSource": audio_url}
        if isinstance(value.get("own"), bool):
            voice["own"] = value["own"]
        yield voice


def merge_catalog(existing: dict, updates: dict, selected_ship_ids: set[str], images_only: bool = False) -> dict:
    """Merge selected JP groups without dropping unrelated prepared ships or skins."""
    existing_ships = existing.get("ships", []) if isinstance(existing, dict) else []
    update_ships = updates.get("ships", []) if isinstance(updates, dict) else []
    by_ship = {str(ship.get("shipId")): ship for ship in update_ships if isinstance(ship, dict)}
    merged = []
    found = set()
    for ship in existing_ships:
        if not isinstance(ship, dict):
            continue
        ship_id = str(ship.get("shipId") or "")
        update = by_ship.get(ship_id) if ship_id in selected_ship_ids else None
        if not update:
            merged.append(ship)
            continue
        found.add(ship_id)
        skin_by_id = {str(skin.get("skinId")): skin for skin in update.get("skins", [])
                      if isinstance(skin, dict)}
        skins = []
        for old_skin in ship.get("skins", []):
            if not isinstance(old_skin, dict):
                continue
            skin_id = str(old_skin.get("skinId") or "")
            replacement = skin_by_id.pop(skin_id, None)
            if replacement is None:
                skins.append(old_skin)
            else:
                merged_skin = {**old_skin, **replacement}
                if images_only:
                    for field in ("voices", "dockPortraitPath", "dockPortraitSource", "dockPortraitAvailable",
                                  "dockPortraitWidth", "dockPortraitHeight", "dockPortraitSha256"):
                        if field in old_skin:
                            merged_skin[field] = old_skin[field]
                skins.append(merged_skin)
        skins.extend(skin_by_id.values())
        merged.append({**ship, **update, "skins": skins})
    merged.extend(ship for ship_id, ship in by_ship.items() if ship_id not in found)
    return {**updates, "ships": merged}


def prepare(ship_ids: tuple[str, ...] = SAMPLE_SHIPS, download: bool = True,
            skin_ids: tuple[str, ...] | None = None, images_only: bool = False) -> dict:
    rows, revision = load_source(set(skin_ids or ()))
    # Some older JP metadata snapshots contain replacement question marks for
    # newly added collaboration rows. The full JP Dock name manifest is built
    # from the same ship IDs and is the authoritative local fallback. Keep this
    # correction in the generator so a catalog rebuild does not reintroduce
    # corrupted display names.
    dock_names = {}
    try:
        value = json.loads((ASSETS / "dock-full-names-ja.json").read_text(encoding="utf-8"))
        if isinstance(value, dict):
            dock_names = {str(key): name for key, name in value.items() if isinstance(name, str) and name}
    except (OSError, ValueError):
        pass

    def usable_name(value, ship_id):
        if isinstance(value, str) and value and "?" not in value:
            return value
        return dock_names.get(str(ship_id)) or (value if isinstance(value, str) and value else f"Skin {ship_id}")

    selected = set(ship_ids)
    ships: dict[str, dict] = {}
    selected_skin_ids = set(skin_ids or ())
    skin_rows = [row for row in rows if isinstance(row, dict) and str(row.get("ship_group")) in selected
                 and (not selected_skin_ids or str(row.get("id")) in selected_skin_ids)]
    if selected_skin_ids and {str(row.get("id")) for row in skin_rows} != selected_skin_ids:
        raise ValueError("Requested skin IDs do not exactly match JP metadata within the selected ships")
    for row in sorted(skin_rows, key=lambda x: (str(x["ship_group"]), int(x["id"]))):
        ship_id = str(row["ship_group"])
        skin_id = str(row["id"])
        painting = row.get("painting")
        if not isinstance(painting, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", painting):
            continue
        ship = ships.setdefault(ship_id, {"shipId": ship_id, "name": "", "skins": []})
        if not ship["name"] or row.get("group_index") == 0:
            ship["name"] = usable_name(row.get("name"), ship_id)
        skin = skin_record(row)
        skin["name"] = usable_name(skin.get("name"), ship_id)
        image_rel, image_url = skin["imagePath"], skin["imageSource"]
        portrait_rel, portrait_url = skin["dockPortraitPath"], skin["dockPortraitSource"]
        try:
            metadata = json.loads(request_bytes(f"{DATA_BASE}/voices/JP/{skin_id}.json", 2 * 1024 * 1024))
        except (OSError, ValueError, urllib.error.URLError):
            metadata = {}
        for voice in voice_records(metadata):
            audio_rel, audio_url = voice["audioPath"], voice["audioSource"]
            if download and not images_only:
                try:
                    audio = local_media(ROOT / audio_rel, audio_url, MAX_AUDIO_BYTES, valid_ogg)
                    voice["available"] = True
                    voice["sha256"] = hashlib.sha256(audio).hexdigest()
                except (OSError, ValueError, urllib.error.URLError):
                    continue
            elif images_only:
                audio_path = ROOT / voice["audioPath"]
                try:
                    audio = audio_path.read_bytes()
                    voice["available"] = valid_ogg(audio)
                    if voice["available"]:
                        voice["sha256"] = hashlib.sha256(audio).hexdigest()
                except OSError:
                    voice["available"] = False
            skin["voices"].append(voice)
        if download and not images_only:
            try:
                portrait_bytes = local_media(ROOT / portrait_rel, portrait_url, MAX_DOCK_ICON_BYTES, dock_icon_dimensions)
                skin["dockPortraitAvailable"] = True
                skin["dockPortraitWidth"], skin["dockPortraitHeight"] = dock_icon_dimensions(portrait_bytes)
                skin["dockPortraitSha256"] = hashlib.sha256(portrait_bytes).hexdigest()
            except (OSError, ValueError, urllib.error.URLError):
                skin["dockPortraitAvailable"] = False
        if download:
            image_path = ROOT / image_rel
            try:
                image_bytes = local_media(image_path, image_url, MAX_IMAGE_BYTES, valid_image)
                skin["imageBytes"] = len(image_bytes)
                skin["imageSha256"] = hashlib.sha256(image_bytes).hexdigest()
                skin["imageAvailable"] = True
            except (OSError, ValueError, urllib.error.URLError):
                skin["imageAvailable"] = False
                skin.pop("imagePath")
        ship["skins"].append(skin)
    if revision.startswith("lua:"):
        lua_revision, source_revision = revision.removeprefix("lua:").split("|base:", 1)
        skin_catalog_source = f"https://github.com/AzurLaneTools/AzurLaneData/blob/{source_revision}/JP/ShareCfg/ship_skin_template.json"
        supplemental_source = f"https://github.com/AzurLaneTools/AzurLaneLuaScripts/blob/{lua_revision}/JP/sharecfgdata/ship_skin_template.lua"
    else:
        source_revision = revision
        skin_catalog_source = f"https://github.com/AzurLaneTools/AzurLaneData/blob/{revision}/JP/ShareCfg/ship_skin_template.json"
        supplemental_source = None
    result = {
        "schemaVersion": 1,
        "source": {
            "skinCatalog": skin_catalog_source,
            "voiceMetadata": f"{DATA_BASE}/voices/JP/<skinId>.json",
            "painting": f"{ASSET_BASE}/JP/painting/<painting>.png",
            "shipyardIcon": f"{ASSET_BASE}/JP/shipyardicon/<painting>.png",
            "voiceAudio": f"{ASSET_BASE}/JP/voicelines/<cue>.ogg",
            "revision": source_revision,
            **({"targetedSkinCatalog": supplemental_source, "targetedSkinCatalogRevision": lua_revision}
               if supplemental_source else {}),
        },
        "ships": list(ships.values()),
    }
    if download:
        previous = {}
        if OUTPUT.is_file():
            try:
                previous = json.loads(OUTPUT.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                previous = {}
        result = merge_catalog(previous, result, selected, images_only)
        atomic_write(OUTPUT, json.dumps(result, ensure_ascii=False, indent=2).encode("utf-8"))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ships", nargs="+", default=list(SAMPLE_SHIPS))
    parser.add_argument("--skin-ids", nargs="+", help="Restrict preparation to these exact JP skin IDs")
    parser.add_argument("--images-only", action="store_true", help="Prepare paintings without voices or Dock icons")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    result = prepare(tuple(args.ships), not args.dry_run, tuple(args.skin_ids) if args.skin_ids else None,
                     args.images_only)
    skins = [skin for ship in result["ships"] for skin in ship["skins"]]
    print(f"ships={len(result['ships'])} skins={len(skins)} live2d_skins={sum(s['kind']=='live2d' for s in skins)} static_skins={sum(s['kind']=='static' for s in skins)} images={sum(bool(s.get('imageAvailable')) for s in skins)} voices={sum(len(s['voices']) for s in skins)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
