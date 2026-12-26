"""Exact JP voice recovery. Only apply publishes files; the catalog is committed last."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import wave

import alr065_prepare_jp as library
from alr067_recover_missing import resolve_voice
import prepare_static_skin_mvp as static
from tools import recover_local_voice_gaps as banks
from tools import import_jp_static_incremental as transactions

AUDIO = "assets/static-skins/audio/"
CUE = re.compile(r"cv-[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+")
CACHE = "assets/alr100-voice-recovery"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(root, relative):
    path = root / relative
    if not path.resolve().is_relative_to((root / "assets").resolve()):
        raise ValueError("outside assets")
    return path


def install(path, data):
    """Atomic no-clobber publication even if a different writer races the check."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    try:
        try:
            os.link(tmp.name, path)
        except FileExistsError:
            if path.read_bytes() != data:
                raise
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def local_audio(root, cue, hashes):
    if not CUE.fullmatch(cue):
        return {"error": "unsupported-cue"}
    rejected = []
    for prefix, ext in ((AUDIO, ".ogg"), (AUDIO, ".wav"),
                        ("assets/jp-library/media/voice/", ".ogg"), ("assets/alr067/decoded/", ".wav")):
        relative = prefix + cue + ext
        target = AUDIO + cue + ext
        try:
            path = safe_path(root, relative)
            if not path.is_file():
                continue
            if path.stat().st_size > static.MAX_AUDIO_BYTES:
                raise ValueError("oversized")
            data = path.read_bytes()
            if ext == ".ogg":
                if not static.valid_ogg(data):
                    raise ValueError("invalid OGG")
            else:
                banks.validate_pcm(path)
            digest = sha(data)
            if hashes.get(target) and hashes[target] != {digest}:
                raise ValueError("catalog hash conflict")
            if prefix != AUDIO and safe_path(root, target).exists():
                raise FileExistsError(target)
            source = dict(kind="exact-local", path=relative)
            proof = safe_path(root, f"{CACHE}/proof/{cue}.json")
            if prefix == AUDIO and ext == ".wav" and proof.is_file():
                receipt = json.loads(proof.read_bytes())
                if receipt["sha256"] != digest or receipt["cue"] != cue:
                    raise ValueError("recovery proof mismatch")
                source = receipt["source"]
                if not isinstance(source, dict) or source.get("kind") != "installed-mumu-jp-voice-bank":
                    raise ValueError("invalid bank proof")
                if source.get("bank") != f"AssetBundles/cue/{cue.split('/')[0]}.b" or "path" in source:
                    raise ValueError("bank proof mismatch")
            return dict(audioCue=cue, audioPath=target, sha256=digest,
                        status="local" if prefix == AUDIO else "cache-only",
                        available=prefix == AUDIO, recoverySource=source)
        except (ValueError, wave.Error, EOFError, OSError, TypeError, KeyError) as exc:
            rejected.append([relative, str(exc)])
    if rejected:
        return dict(error="invalid-local", resolution="blocked-manual-review", rejected=rejected)
    return {}


def bank_group(root, bank, cues, expected, adb, serial, cli):
    record = dict(bank=bank, requested=len(cues))
    outputs = {}
    try:
        if not expected:
            raise ValueError("bank-not-in-manifest")
        record.update(expected)
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            paths = [safe_path(root, f"assets/{folder}/cue/{bank}.b")
                     for folder in ("alr067", "alr097-voice-recovery", "alr100-voice-recovery")]
            path = next((p for p in paths if banks.bank_matches(p, expected)), paths[-1])
            record["pulled"] = banks.ensure_bank(path, expected, work, adb, serial)
            counts = {}
            streams = banks.inspect_bank(cli, path, work, counts=counts)
            for cue in cues:
                stream = streams.get(cue.split("/")[1])
                if stream is None:
                    count = counts.get(cue.split("/")[1], 0)
                    outputs[cue] = dict(error="missing-or-ambiguous-stream", exactMatches=count)
                    continue
                try:
                    data = banks.decode_cue(cli, path, {"cue": cue}, stream, work)
                    target = AUDIO + cue + ".wav"
                    source = dict(kind="installed-mumu-jp-voice-bank", bank=f"AssetBundles/cue/{bank}.b",
                                  bankMd5=expected["md5"], streamIndex=stream["streamInfo"]["index"])
                    proof = dict(cue=cue, source=source, sha256=sha(data))
                    install(safe_path(root, f"{CACHE}/proof/{cue}.json"), json.dumps(proof).encode())
                    install(safe_path(root, target), data)
                    outputs[cue] = dict(audioCue=cue, audioPath=target, sha256=sha(data), status="mumu",
                                        available=True, recoverySource=source)
                except Exception as exc:
                    outputs[cue] = dict(error="decode-or-install", detail=str(exc))
    except Exception as exc:
        record.update(error=type(exc).__name__, detail=str(exc))
        for cue in cues:
            outputs.setdefault(cue, dict(error="bank-failed", bank=bank))
    return record, outputs


def resolve_batch(root, pending, sources, *, adb, serial, cli, online):
    records = []
    missing = defaultdict(list)
    for cue in sorted(pending):
        # A local rejection is a deliberate stop for this cue, not a missing bank.
        if sources[cue].get("error") or sources[cue].get("available"):
            continue
        if online:
            url = f"{static.ASSET_BASE}/JP/voicelines/{cue}.ogg"
            try:
                data = library.download(url, static.MAX_AUDIO_BYTES)
                if not static.valid_ogg(data):
                    raise ValueError("invalid OGG")
                target = AUDIO + cue + ".ogg"
                install(safe_path(root, target), data)
                sources[cue] = dict(audioCue=cue, audioPath=target, sha256=sha(data), status="nagami",
                                    available=True, recoverySource=dict(kind="nagami", url=url))
                continue
            except (OSError, ValueError, library.HTTPException) as exc:
                records.append(dict(cue=cue, oggError=str(exc)))
        missing[cue.split("/")[0]].append(cue)
    if not missing:
        return records
    try:
        if adb:
            serial = banks.find_serial(adb, serial)
            raw = banks.adb_output(adb, serial, "exec-out", "cat", banks.REMOTE_ROOT + "hashes-cv.csv")
            static.atomic_write(root / CACHE / "hashes-cv.csv", raw)
        else:
            raw = next((p.read_bytes() for p in (root / CACHE / "hashes-cv.csv",
                       root / "assets/alr067/hashes-cv.csv") if p.is_file()), b"")
        manifest = banks.load_bank_manifest(raw)
    except Exception as exc:
        records.append(dict(manifestError=str(exc)))
        manifest = {}

    def process(name):
        return bank_group(root, name, missing[name], manifest.get(name), adb, serial, cli)

    with ThreadPoolExecutor(max_workers=4) as pool:
        for record, outputs in pool.map(process, missing):
            records.append(record)
            sources.update(outputs)
    return records


def index_catalog(catalog):
    ships, skins, hashes = {}, {}, defaultdict(set)
    for ship in catalog["ships"]:
        ship_id = str(ship["shipId"])
        if ship_id in ships:
            raise ValueError("duplicate Ship")
        ships[ship_id] = ship
        for skin in ship["skins"]:
            pair = ship_id, str(skin["skinId"])
            if pair in skins:
                raise ValueError("duplicate Skin")
            skins[pair] = skin
            for voice in skin.get("voices", []):
                if voice.get("audioPath") and voice.get("sha256"):
                    hashes[voice["audioPath"]].add(voice["sha256"])
    return ships, skins, hashes


def plan_items(root, pairs, inspections, skins):
    items = []
    for ship, sid in pairs:
        item = dict(shipId=ship, skinId=sid, actions=[])
        items.append(item)
        evidence = inspections[sid]
        routes = [r for r in evidence["viewer"] if r["shipId"] == ship]
        if len(routes) != 1:
            raise ValueError(f"Unknown or ambiguous pair {ship}/{sid}")
        skin = skins.get((ship, sid))
        if skin is None:
            matches = [m for m in evidence["matches"] if str(m["shipId"]) == ship]
            dock = [m for m in matches if m["source"] == "dock"
                    and (m.get("folder") or "").startswith("spine-painting/")]
            models = [m for m in matches if m["source"] == "spine" and dock and
                      m.get("prefab") == dock[0]["folder"].split("/")[-1]]
            if len(dock) != 1 or len(models) != 1:
                item["error"] = "unsupported-registration"
                continue
            item["spineName"] = dock[0]["displayName"]
        cache = root / f"assets/jp-library/voices/{sid}.json"
        try:
            data, digest = library.read_voice_cache(cache)
            item["cacheHash"] = digest
        except (ValueError, OSError) as exc:
            item["error"] = "metadata-missing" if isinstance(exc, FileNotFoundError) else type(exc).__name__
            continue
        primary = {v["key"] for v in static.voice_records(data)}
        for key, row in data.items():
            if key not in primary and "cue2" not in row:
                continue
            current = [v for v in (skin or {}).get("voices", []) if v["key"] == key]
            action = dict(key=key, metadata=row, existing=current,
                          effective=routes[0]["effective"].get(key))
            item["actions"].append(action)
            if len(current) > 1:
                action["error"] = "duplicate-action"
            elif "text" not in row or not row["text"]:
                action["error"] = "missing-text"
        if not item["actions"]:
            item["error"] = "no-cues"
    return items


def materialize(root, candidate):
    """Promote a selected cache candidate only after verifying the destination."""
    source = safe_path(root, candidate["recoverySource"]["path"])
    target = safe_path(root, candidate["audioPath"])
    data = source.read_bytes()
    if sha(data) != candidate["sha256"]:
        raise ValueError("local source changed")
    install(target, data)
    if sha(target.read_bytes()) != candidate["sha256"]:
        raise ValueError("copied audio changed")
    return dict(candidate, status="local", available=True)


def choose(action, sources, *, install_root=None):
    """Reuse ALR-067 ordering and exact action/text check on a temporary row."""
    row = action["metadata"]
    voice = dict(key=action["key"], text=row["text"], available=False)
    voice.update({k: row[k] for k in ("cue", "cue2", "own") if k in row})

    def resolve(cue):
        result = sources[cue]
        if install_root is not None and result.get("status") == "cache-only":
            try:
                result = materialize(install_root, result)
            except (ValueError, OSError) as exc:
                result = dict(error="copy-failed", detail=str(exc), candidate=result)
            sources[cue] = result
        return result if result.get("available") else None

    resolve_voice(voice, row, resolve)
    return voice if voice["available"] else None


def prepare_actions(items, sources):
    for item in items:
        for action in item["actions"]:
            row = action["metadata"]
            action["candidates"] = [row[k] for k in ("cue", "cue2") if k in row]
            if action.get("error"):
                continue
            if action["existing"]:
                existing = action["existing"][0]
                cue = existing.get("audioCue") or existing.get("cue")
                match = sources.get(cue, {})
                exact = cue in action["candidates"] and existing.get("text") == row["text"]
                if (exact and existing.get("available") and match.get("available")
                        and existing.get("audioPath") == match.get("audioPath")):
                    action.update(result="verified", audioCue=cue)
                    continue
                missing = (action.get("effective") or {}).get("file") == "missing"
                if (existing.get("available") and not missing) or not exact or existing.get("cue") != row.get("cue"):
                    action["error"] = "preserved-conflicting-entry"
                    continue
            action["result"] = "pending"


def merge(items, sources, ships, skins, catalog):
    for item in items:
        ship, sid = item["shipId"], item["skinId"]
        skin = skins.get((ship, sid))
        for action in item["actions"]:
            if action.get("result") != "pending":
                continue
            voice = choose(action, sources)
            if not voice:
                action.update(result="failed", error="no-verified-candidate")
                continue
            if skin is None:
                if ship not in ships:
                    ships[ship] = dict(shipId=ship, name=item["spineName"], skins=[])
                    catalog["ships"].append(ships[ship])
                skin = dict(skinId=sid, name=item["spineName"], voices=[])
                ships[ship]["skins"].append(skin)
                skins[ship, sid] = skin
            voices = skin.setdefault("voices", [])
            if action["existing"]:
                old = action["existing"][0]
                voices[voices.index(old)] = {**old, **voice}
            else:
                voices.append(voice)
            action.update(result="reused" if voice["status"] == "local" else "recovered",
                          audioCue=voice["audioCue"], cueField=voice["cueField"])


def publish(root, path, original, catalog, items, sources):
    for item in items:
        if item.get("cacheHash"):
            cache = root / f"assets/jp-library/voices/{item['skinId']}.json"
            if sha(cache.read_bytes()) != item["cacheHash"]:
                raise RuntimeError("metadata drift")
    registered = {a["audioCue"] for item in items for a in item["actions"]
                  if a.get("result") in ("verified", "reused", "recovered")}
    for cue in registered:
        result = sources[cue]
        if not result.get("available") or sha(safe_path(root, result["audioPath"]).read_bytes()) != result["sha256"]:
            raise RuntimeError("audio drift")
    changed = any(a.get("result") in ("reused", "recovered") for i in items for a in i["actions"])
    return publish_catalog(root, path, original, catalog, changed, CACHE)


def publish_catalog(root, path, original, catalog, changed, cache_dir):
    data = (json.dumps(catalog, ensure_ascii=False, indent=2) + "\n").encode() if changed else original
    if path.read_bytes() != original:
        raise RuntimeError("catalog drift")
    if changed:
        receipt = root / cache_dir / "receipt.json"
        payload = json.dumps(dict(before=sha(original), after=sha(data))).encode()
        files = [(path, original), (receipt, receipt.read_bytes() if receipt.exists() else None)]
        journal = transactions.begin_transaction(receipt, files, payload)
        if path.read_bytes() != original:
            transactions.transaction_path(receipt).unlink()
            transactions._remove_transaction_files(journal)
            raise RuntimeError("catalog drift during transaction")
        try:
            static.atomic_write(path, data)
            if sha(path.read_bytes()) != sha(data):
                raise RuntimeError("catalog publication mismatch")
            static.atomic_write(receipt, payload)
        finally:
            transactions.recover_pending_transaction(receipt, path)
    return sha(data)


def run(root, pairs, inspections, before, *, apply, adb, serial, cli, online):
    path = root / "assets/static-skin-catalog.json"
    original = path.read_bytes()
    if sha(original) != before:
        raise RuntimeError("catalog drift during inspection")
    catalog = json.loads(original)
    ships, skins, hashes = index_catalog(catalog)
    items = plan_items(root, pairs, inspections, skins)
    cues = {a["metadata"][k] for i in items for a in i["actions"] for k in ("cue", "cue2") if k in a["metadata"]}
    sources = {cue: local_audio(root, cue, hashes) for cue in sorted(cues)}
    prepare_actions(items, sources)
    records = []
    after = before
    if apply:
        backup = root / CACHE / f"static-{before}.json"
        install(backup, original)
        pending_actions = [a for item in items for a in item["actions"] if a.get("result") == "pending"]
        # ALR-067 tries the explicit alternate only if the primary could not be installed.
        for action in pending_actions:
            choose(action, sources, install_root=root)
        for field in ("cue", "cue2"):
            pending = {a["metadata"][field] for a in pending_actions
                       if field in a["metadata"] and not choose(a, sources)}
            records.extend(resolve_batch(root, pending, sources, adb=adb, serial=serial, cli=cli, online=online))
        merge(items, sources, ships, skins, catalog)
        after = publish(root, path, original, catalog, items, sources)
    for cue, result in sources.items():
        if not result:
            result.update(bank=cue.split("/")[0], status="unresolved",
                          candidates=(["nagami-ogg"] if online else []) + ["local-bank"] +
                          (["installed-mumu"] if adb else []))
    for item in items:
        counts = Counter(a.get("result", "failed") for a in item["actions"])
        verified = sum(counts[k] for k in ("verified", "reused", "recovered"))
        item["counts"] = counts
        item["coverage"] = "none" if not verified else "full" if verified == len(item["actions"]) else "partial"
    summary = dict(identities=len(items), uniqueCues=len(cues), before=before, after=after,
                   coverage=Counter(i["coverage"] for i in items),
                   actions=Counter(a.get("result", "failed") for i in items for a in i["actions"]),
                   sources=Counter(v.get("status", v.get("error")) for v in sources.values()),
                   banks=sum("bank" in r for r in records), pulled=sum(bool(r.get("pulled")) for r in records))
    return dict(mode="apply" if apply else "plan", summary=summary, items=items, sources=sources, banks=records)
