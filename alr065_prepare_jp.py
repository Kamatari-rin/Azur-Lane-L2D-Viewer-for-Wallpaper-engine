"""Prepare current JP skins for the existing offline Viewer."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from urllib.error import HTTPError
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import prepare_static_skin_mvp as nagami
from prepare_full_dock import FULL_CATALOG

OUT = nagami.ASSETS / "jp-library"
MEDIA = {
    "painting": (nagami.MAX_IMAGE_BYTES, nagami.valid_image),
    "shipyardicon": (nagami.MAX_DOCK_ICON_BYTES, nagami.dock_icon_dimensions),
    "voicelines": (nagami.MAX_AUDIO_BYTES, nagami.valid_ogg),
}


def save(path, value):
    nagami.atomic_write(path, json.dumps(value, ensure_ascii=False, indent=2).encode())


def download(url, limit):
    for attempt in range(3):
        delay = 2 ** (attempt + 1)
        try:
            return nagami.request_bytes(url, limit)
        except HTTPError as exc:
            if attempt == 2 or (exc.code not in (408, 429) and exc.code < 500):
                raise
            retry = (exc.headers or {}).get("Retry-After")
            if retry:
                try:
                    seconds = int(retry) if retry.isdigit() else parsedate_to_datetime(retry).timestamp() - time.time()
                    delay = max(delay, seconds)
                except (TypeError, ValueError, OverflowError):
                    pass
        except (OSError, HTTPException):
            if attempt == 2:
                raise
        delay = min(delay, 30)
        print(f"Retry {attempt + 1} in {delay:.1f}s {url}", file=sys.stderr, flush=True)
        time.sleep(delay)


def validate_skin_id(skin_id):
    if not re.fullmatch("[0-9]+", str(skin_id)):
        raise ValueError("Expected decimal skinId")
    return str(skin_id)


def parse_voice_metadata(raw):
    def unique_fields(pairs):
        row = dict(pairs)
        if len(row) != len(pairs):
            raise ValueError("Duplicate JP metadata field")
        return row

    try:
        data = json.loads(raw, object_pairs_hook=unique_fields)
    except RecursionError as exc:
        raise ValueError("Excessive metadata nesting") from exc
    if not isinstance(data, dict):
        raise ValueError("Expected a JP voice object")
    for action, row in data.items():
        if not action.strip() or not isinstance(row, dict):
            raise ValueError("Invalid voice entry")
        if action == "_cv" and ("cue" in row or "cue2" in row):
            raise ValueError("Unexpected cue in voice header")
        if action != "_cv" and not any(k in row for k in ("cue", "cue2", "text")):
            raise ValueError("Unrecognized voice entry")
        if "text" in row and not isinstance(row["text"], str):
            raise ValueError("Invalid voice text")
        if "own" in row and not isinstance(row["own"], bool):
            raise ValueError("Invalid ownership flag")
        for field in ("cue", "cue2"):
            if field in row and not nagami.valid_voice_cue(row[field]):
                raise ValueError("Invalid voice cue")
    return data


def read_voice_cache(path):
    raw = path.read_bytes()
    return parse_voice_metadata(raw), hashlib.sha256(raw).hexdigest()


def lookup_metadata(skin_id, *, refresh=False, library=None):
    sid = validate_skin_id(skin_id)
    path = (library or OUT) / "voices" / f"{sid}.json"
    url = f"{nagami.DATA_BASE}/voices/JP/{sid}.json"
    result = dict(skinId=sid, url=url, cacheBefore="missing", cacheAfter="missing")
    cached = None
    try:
        cached, _ = read_voice_cache(path)
    except FileNotFoundError:
        pass
    except ValueError:
        result.update(cacheBefore="invalid", cacheAfter="invalid")
    except OSError as exc:
        return dict(result, status="io-error", cacheBefore="unreadable", cacheAfter="unreadable",
                    error=type(exc).__name__)
    else:
        result.update(cacheBefore="valid", cacheAfter="valid")
        if not refresh:
            return dict(result, status="cached", data=cached)
    try:
        data = parse_voice_metadata(download(url, 2 * 1024 * 1024))
    except HTTPError as exc:
        return dict(result, status="not-found" if exc.code == 404 else "http-error", http=exc.code)
    except (OSError, HTTPException) as exc:
        return dict(result, status="network-error", error=type(exc).__name__)
    except ValueError as exc:
        return dict(result, status="malformed", error=str(exc))
    # An empty refresh is evidence about the endpoint, not a reason to discard a good cache.
    if cached is None or any("cue" in v or "cue2" in v for v in data.values()):
        try:
            save(path, data)
        except OSError as exc:
            return dict(result, status="io-error", error=type(exc).__name__, data=data)
        result["cacheAfter"] = "valid"
    else:
        result["preserved"] = True
    return dict(result, status="fetched", data=data)


def metadata(skin_id):
    result = lookup_metadata(skin_id)
    return result.get("data"), "nagami" if result["status"] == "fetched" else result["status"]


def fetch(job):
    role, relative, url, candidates = job
    limit, validate = MEDIA[role]
    dest = nagami.ROOT / relative
    for source, path in [("cached", dest), *candidates]:
        try:
            if path.is_file() and path.stat().st_size <= limit:
                data = path.read_bytes()
                if validate(data):
                    if path != dest:
                        nagami.atomic_write(dest, data)
                    return source, hashlib.sha256(data).hexdigest()
        except OSError:
            continue
    data, status = fetch_media(role, url)
    if data:
        try:
            nagami.atomic_write(dest, data)
        except OSError as exc:
            return str(exc), None
        return status, hashlib.sha256(data).hexdigest()
    return status, None


def fetch_media(role, url):
    limit, validate = MEDIA[role]
    try:
        data = download(url, limit)
        if validate(data):
            return data, "nagami"
    except (OSError, ValueError, HTTPException) as exc:
        return None, str(exc)
    return None, "invalid media"


def jobs_for(skin, dock, mumu, *, root=None):
    painting = skin["painting"]
    old = (root / "assets/jp-library" if root else OUT) / "media" / painting
    for role, field, legacy in (("painting", "image", "image.png"),
                                ("shipyardicon", "dockPortrait", "portrait.png")):
        url = skin[field + "Source"]
        candidates = [("legacy", old / legacy)]
        if role == "shipyardicon" and dock.get("portraitSource") == url and dock.get("portraitPath"):
            candidates.append(("dock", (root or nagami.ROOT) / dock["portraitPath"]))
        if mumu:
            candidates.append(("mumu", mumu / role / f"{painting}.png"))
        yield role, skin[field + "Path"], url, candidates
    for voice in skin["voices"]:
        cue = voice["cue"]
        candidates = []
        if "/" not in cue:
            candidates.append(("legacy", OUT / "media" / "voice" / f"{cue}.ogg"))
        if mumu:
            candidates.append(("mumu", mumu / "voicelines" / f"{cue}.ogg"))
        yield "voicelines", voice["audioPath"], voice["audioSource"], candidates


def publish(skins, previous, dock, revision):
    ships = {str(ship["shipId"]): ship for ship in previous.get("ships", [])
             if str(ship["shipId"]) in dock}
    for skin in skins:
        ship_id = skin["shipId"]
        ship = ships.setdefault(ship_id, {"shipId": ship_id, "name": dock[ship_id]["displayName"], "skins": []})
        entries = ship["skins"]
        record = dict(skin)
        record["voices"] = [v for v in skin["voices"] if v["available"]]
        for index, old in enumerate(entries):
            if str(old["skinId"]) == skin["skinId"]:
                entries[index] = record
                break
        else:
            entries.append(record)
    previous.update(schemaVersion=1, ships=list(ships.values()))
    previous["lastBatchRevision"] = revision
    save(nagami.OUTPUT, previous)


def prepare(mumu=None, workers=8, limit=None, dry_run=False, ships=None):
    dock = {str(item["shipId"]): item for item in json.loads(FULL_CATALOG.read_bytes())}
    if not dock:
        raise ValueError("Prepare dock-catalog-full.json first")
    rows, revision = nagami.load_source()
    current = [row for row in rows if isinstance(row, dict) and str(row.get("ship_group")) in dock
               and str(row.get("id", "")).isdigit() and re.fullmatch(r"[A-Za-z0-9_-]+", row.get("painting") or "")]
    matched = {str(row["ship_group"]) for row in current}
    selected = set(ships or dock)
    if selected - dock.keys():
        raise ValueError(f"Unknown Dock groups: {sorted(selected - dock.keys())}")
    rows = sorted((r for r in current if str(r["ship_group"]) in selected),
                  key=lambda r: (str(r["ship_group"]), int(r["id"])))[:limit]
    skins = [dict(nagami.skin_record(row), shipId=str(row["ship_group"]),
                  animationPrefab=row.get("prefab")) for row in rows]
    summary = {"revision": revision, "dockGroups": len(dock), "matchedGroups": len(matched), "currentSkins": len(current),
               "unmatchedGroups": sorted(dock.keys() - matched), "selectedSkins": len(skins)}
    manifest = {"schemaVersion": 1, "revision": revision, "skins": skins, "summary": summary}
    if dry_run or not skins:
        return manifest

    previous = json.loads(nagami.OUTPUT.read_bytes()) if nagami.OUTPUT.exists() else {}
    existing = {(str(ship["shipId"]), str(s["skinId"])): s
                for ship in previous.get("ships", []) for s in ship["skins"]}
    jobs = {}
    errors = {}
    summary["errors"] = errors
    print(f"JP {revision}: {len(skins)} skins", flush=True)
    counts = {role: Counter() for role in MEDIA}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for skin, (data, status) in zip(skins, pool.map(metadata, (s["skinId"] for s in skins))):
            skin["metadataStatus"] = status
            skin["metadataAvailable"] = data is not None
            if data is None:
                errors[f"voices/JP/{skin['skinId']}.json"] = status
                old = existing.get((skin["shipId"], skin["skinId"]), {})
                data = {v["key"]: v for v in old.get("voices", [])}
            skin["voices"] = list(nagami.voice_records(data))
            for job in jobs_for(skin, dock[skin["shipId"]], mumu):
                path = job[1]
                if path not in jobs:
                    jobs[path] = (job[0], pool.submit(fetch, job))

        results = {}
        for path, (role, future) in jobs.items():
            source, digest = future.result()
            if not digest:
                errors[path] = source
                source = "missing"
            counts[role][source] += 1
            results[path] = source, digest
            if len(results) % 500 == 0:
                print(f"{len(results)}/{len(jobs)} media, {len(errors)} errors", flush=True)
    for skin in skins:
        for field in ("image", "dockPortrait"):
            source, digest = results[skin[field + "Path"]]
            skin[field + "Status"] = source
            skin[field + "Available"] = bool(digest)
            if digest:
                skin[field + "Sha256"] = digest
        if skin["dockPortraitAvailable"]:
            skin.update(dockPortraitWidth=216, dockPortraitHeight=288)
        for voice in skin["voices"]:
            source, digest = results[voice["audioPath"]]
            voice.update(available=bool(digest), status=source, sha256=digest)
    summary["missingMetadata"] = [s["skinId"] for s in skins if not s["metadataAvailable"]]
    for role, sources in counts.items():
        summary[role] = {"ready": sum(sources.values()) - sources["missing"],
                         "missing": sources["missing"], "sources": sources}
    publish(skins, previous, dock, revision)
    save(OUT / "manifest.json", manifest)
    save(OUT / "report.json", summary)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mumu-root", type=Path)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--ships", nargs="+")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.workers < 1 or (args.limit is not None and args.limit < 1):
        parser.error("--workers and --limit must be positive")
    result = prepare(args.mumu_root, args.workers, args.limit, args.dry_run, args.ships)
    print(json.dumps({k: v for k, v in result["summary"].items() if k != "errors"}))


if __name__ == "__main__":
    main()
